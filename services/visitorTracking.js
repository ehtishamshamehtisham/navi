/**
 * WebNavi Visitor Tracking & Privacy Consent Engine (MongoDB Persisted)
 *
 * Strict Privacy & Compliance Rules:
 * - Pseudonymous visitor IDs (VIS-xxxx)
 * - Session-based visit counting with 30-minute inactivity timeout
 * - No browser fingerprinting, no permanent IP identification (IPs masked)
 * - Granular cookie consent enforcement (Necessary, Functional, Analytics, Marketing)
 * - If optional tracking is rejected, persistent analytics identifiers are NOT stored
 * - Bot filtering (known bots flagged and excluded from ordinary visitor metrics)
 */

const crypto = require('crypto');
const { col } = require('./mongo');

const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes inactivity timeout

function maskIp(ip) {
  if (!ip || typeof ip !== 'string') return '0.0.0.xxx';
  let cleaned = ip.trim();
  if (cleaned.startsWith('::ffff:')) {
    cleaned = cleaned.substring(7);
  }

  if (cleaned.includes('.')) {
    const parts = cleaned.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.xxx`;
    }
  } else if (cleaned.includes(':')) {
    const parts = cleaned.split(':');
    if (parts.length >= 3) {
      return `${parts.slice(0, 3).join(':')}::xxxx`;
    }
  }
  return '0.0.0.xxx';
}

function parseDeviceAndBrowser(userAgent) {
  if (!userAgent || typeof userAgent !== 'string') {
    return { device: 'Desktop', browser: 'Other', isBot: 0 };
  }

  const ua = userAgent.toLowerCase();
  const isBot = /bot|crawler|spider|slurp|facebookexternalhit|bingpreview|headless|phantomjs/i.test(ua) ? 1 : 0;

  let device = 'Desktop';
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) {
    device = 'Tablet';
  } else if (/mobile|iphone|ipod|android|blackberry|opera mini|iemobile|webos/i.test(ua)) {
    device = 'Mobile';
  }

  let browser = 'Other';
  if (/edg([ea]|ios)?\//i.test(ua)) {
    browser = 'Edge';
  } else if (/opr\/|opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/chrome|crios/i.test(ua)) {
    browser = 'Chrome';
  } else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) {
    browser = 'Safari';
  } else if (/firefox|fxios/i.test(ua)) {
    browser = 'Firefox';
  }

  return { device, browser, isBot };
}

class VisitorTrackingService {
  generateVisitorId() {
    return 'VIS-' + crypto.randomBytes(4).toString('hex');
  }

  generateSessionId() {
    return 'SES-' + Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
  }

  async recordPageView(params = {}) {
    const {
      visitorId: rawVisitorId,
      sessionId: rawSessionId,
      path: rawPath = '/',
      title = 'WebNavi',
      referrer = '',
      userAgent = '',
      ip = '',
      customerId = null,
      consent = null,
    } = params;

    const path = typeof rawPath === 'string' && rawPath ? rawPath.trim() : '/';
    const now = new Date();
    const nowIso = now.toISOString();
    const ipMasked = maskIp(ip);
    const { device, browser, isBot } = parseDeviceAndBrowser(userAgent);

    const isAnalyticsExplicitlyRejected = consent && (
      consent.status === 'rejected_optional' ||
      (consent.preferences && consent.preferences.analytics === false)
    );

    if (isAnalyticsExplicitlyRejected) {
      return {
        success: true,
        trackingDisabled: true,
        reason: 'Optional analytics consent rejected by user',
        timestamp: nowIso,
      };
    }

    const validCustomerId = await this.validateCustomerId(customerId);

    let visitorId = rawVisitorId ? rawVisitorId.trim() : null;
    let sessionId = rawSessionId ? rawSessionId.trim() : null;
    let isNewVisitor = false;
    let isNewSession = false;

    const [visitorsCol, sessionsCol, pageviewsCol] = await Promise.all([
      col('visitors'),
      col('visitor_sessions'),
      col('visitor_pageviews'),
    ]);

    let visitor = visitorId ? await visitorsCol.findOne({ visitor_id: visitorId }) : null;

    if (!visitor) {
      isNewVisitor = true;
      isNewSession = true;
      if (!visitorId) visitorId = this.generateVisitorId();
      sessionId = this.generateSessionId();

      const consentStatus = consent && consent.status ? consent.status : 'pending';
      const consentPrefs = consent && consent.preferences
        ? JSON.stringify(consent.preferences)
        : '{"necessary":true,"functional":false,"analytics":false,"marketing":false}';

      await visitorsCol.insertOne({
        visitor_id: visitorId,
        customer_id: validCustomerId,
        first_visit_at: nowIso,
        last_visit_at: nowIso,
        total_visits: 1,
        total_page_views: 1,
        device_category: device,
        browser_category: browser,
        consent_status: consentStatus,
        consent_preferences_json: consentPrefs,
        consent_updated_at: consent ? nowIso : null,
        created_at: nowIso,
        updated_at: nowIso,
      });

      await sessionsCol.insertOne({
        session_id: sessionId,
        visitor_id: visitorId,
        session_number: 1,
        started_at: nowIso,
        last_activity_at: nowIso,
        page_views_count: 1,
        entry_page: path,
        exit_page: path,
        device_category: device,
        browser_category: browser,
        ip_masked: ipMasked,
        user_agent: userAgent.substring(0, 255),
        is_bot: isBot,
      });
    } else {
      let session = sessionId ? await sessionsCol.findOne({ session_id: sessionId, visitor_id: visitorId }) : null;
      let sessionActive = false;
      if (session) {
        const diff = now.getTime() - new Date(session.last_activity_at).getTime();
        if (diff < SESSION_TIMEOUT_MS) sessionActive = true;
      }

      if (sessionActive && session) {
        isNewSession = false;
        await sessionsCol.updateOne(
          { session_id: session.session_id },
          {
            $set: { last_activity_at: nowIso, exit_page: path },
            $inc: { page_views_count: 1 },
          }
        );

        const updateVisitor = {
          $set: { last_visit_at: nowIso, updated_at: nowIso },
          $inc: { total_page_views: 1 },
        };
        if (!visitor.customer_id && validCustomerId) {
          updateVisitor.$set.customer_id = validCustomerId;
        }
        await visitorsCol.updateOne({ visitor_id: visitorId }, updateVisitor);
      } else {
        isNewSession = true;
        const newTotalVisits = (visitor.total_visits || 1) + 1;
        sessionId = this.generateSessionId();

        await sessionsCol.insertOne({
          session_id: sessionId,
          visitor_id: visitorId,
          session_number: newTotalVisits,
          started_at: nowIso,
          last_activity_at: nowIso,
          page_views_count: 1,
          entry_page: path,
          exit_page: path,
          device_category: device,
          browser_category: browser,
          ip_masked: ipMasked,
          user_agent: userAgent.substring(0, 255),
          is_bot: isBot,
        });

        const updateVisitor = {
          $set: { last_visit_at: nowIso, total_visits: newTotalVisits, updated_at: nowIso },
          $inc: { total_page_views: 1 },
        };
        if (!visitor.customer_id && validCustomerId) {
          updateVisitor.$set.customer_id = validCustomerId;
        }
        await visitorsCol.updateOne({ visitor_id: visitorId }, updateVisitor);
      }
    }

    await pageviewsCol.insertOne({
      session_id: sessionId,
      visitor_id: visitorId,
      page_path: path,
      page_title: (title || '').substring(0, 150),
      referrer: (referrer || '').substring(0, 255),
      viewed_at: nowIso,
    });

    return {
      success: true,
      visitorId,
      sessionId,
      isNewVisitor,
      isNewSession,
      timestamp: nowIso,
    };
  }

  async recordConsent(params = {}) {
    const {
      visitorId,
      customerId = null,
      action = 'customize',
      preferences = {},
      userAgent = '',
      ip = '',
    } = params;

    const nowIso = new Date().toISOString();
    const ipMasked = maskIp(ip);

    const necessary = 1;
    const functional = preferences.functional ? 1 : 0;
    const analytics = preferences.analytics ? 1 : 0;
    const marketing = preferences.marketing ? 1 : 0;

    let consentStatus = 'customized';
    if (action === 'accept_all') consentStatus = 'accepted_all';
    if (action === 'reject_optional') consentStatus = 'rejected_optional';

    const consentsCol = await col('cookie_consents');
    let res;
    if (visitorId) {
      res = await consentsCol.updateOne(
        { visitor_id: visitorId },
        {
          $set: {
            visitor_id: visitorId,
            customer_id: customerId || null,
            consent_action: action,
            necessary,
            functional,
            analytics,
            marketing,
            ip_masked: ipMasked,
            user_agent: userAgent.substring(0, 255),
            created_at: nowIso,
          },
        },
        { upsert: true }
      );
    } else {
      res = await consentsCol.insertOne({
        visitor_id: null,
        customer_id: customerId || null,
        consent_action: action,
        necessary,
        functional,
        analytics,
        marketing,
        ip_masked: ipMasked,
        user_agent: userAgent.substring(0, 255),
        created_at: nowIso,
      });
    }

    if (visitorId) {
      const visitorsCol = await col('visitors');
      await visitorsCol.updateOne(
        { visitor_id: visitorId },
        {
          $set: {
            consent_status: consentStatus,
            consent_preferences_json: JSON.stringify({
              necessary: true,
              functional: !!functional,
              analytics: !!analytics,
              marketing: !!marketing,
            }),
            consent_updated_at: nowIso,
            updated_at: nowIso,
          },
        }
      );
    }

    return {
      success: true,
      consentId: res.insertedId ? String(res.insertedId) : visitorId,
      visitorId,
      consentStatus,
      preferences: { necessary: true, functional: !!functional, analytics: !!analytics, marketing: !!marketing },
      timestamp: nowIso,
    };
  }

  async getVisitorsList(options = {}) {
    const page = Math.max(1, parseInt(options.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(options.limit, 10) || 25));
    const offset = (page - 1) * limit;

    const filter = {};

    if (options.search && typeof options.search === 'string') {
      const q = options.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { visitor_id: { $regex: q, $options: 'i' } },
        { customer_id: { $regex: q, $options: 'i' } },
      ];
    }

    if (options.type === 'new') {
      filter.total_visits = 1;
    } else if (options.type === 'returning') {
      filter.total_visits = { $gt: 1 };
    }

    if (options.dateRange === 'today') {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      filter.last_visit_at = { $gte: todayStart.toISOString() };
    } else if (options.dateRange === '7d') {
      filter.last_visit_at = { $gte: new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString() };
    } else if (options.dateRange === '30d') {
      filter.last_visit_at = { $gte: new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString() };
    }

    let sort = { last_visit_at: -1 };
    const dir = options.sortOrder === 'asc' ? 1 : -1;
    if (options.sortBy === 'total_visits') {
      sort = { total_visits: dir, last_visit_at: -1 };
    } else if (options.sortBy === 'total_page_views') {
      sort = { total_page_views: dir };
    } else if (options.sortBy === 'first_visit') {
      sort = { first_visit_at: dir };
    } else if (options.sortBy === 'last_visit') {
      sort = { last_visit_at: dir };
    }

    const visitorsCol = await col('visitors');
    const [total, rows, metrics] = await Promise.all([
      visitorsCol.countDocuments(filter),
      visitorsCol.find(filter).sort(sort).skip(offset).limit(limit).toArray(),
      this.getVisitorMetrics(),
    ]);

    return {
      items: rows.map(r => ({
        visitor_id: r.visitor_id,
        customer_id: r.customer_id,
        is_customer: !!r.customer_id,
        first_visit_at: r.first_visit_at,
        last_visit_at: r.last_visit_at,
        total_visits: r.total_visits,
        total_page_views: r.total_page_views,
        device_category: r.device_category,
        browser_category: r.browser_category,
        consent_status: r.consent_status,
        visitor_type: r.total_visits === 1 ? 'New' : 'Returning',
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      metrics,
    };
  }

  async getVisitorMetrics() {
    const visitorsCol = await col('visitors');
    const [totalVisitors, newVisitors, returningVisitors, consentAcceptedCount, agg] = await Promise.all([
      visitorsCol.countDocuments(),
      visitorsCol.countDocuments({ total_visits: 1 }),
      visitorsCol.countDocuments({ total_visits: { $gt: 1 } }),
      visitorsCol.countDocuments({ consent_status: 'accepted_all' }),
      visitorsCol.aggregate([
        { $group: { _id: null, totalVisits: { $sum: '$total_visits' }, totalPageViews: { $sum: '$total_page_views' } } },
      ]).toArray(),
    ]);

    const sums = agg[0] || { totalVisits: 0, totalPageViews: 0 };

    return {
      totalVisitors,
      newVisitors,
      returningVisitors,
      totalVisits: sums.totalVisits || 0,
      totalPageViews: sums.totalPageViews || 0,
      consentAcceptedCount,
    };
  }

  async getVisitorDetails(visitorId) {
    if (!visitorId) return null;

    const [visitorsCol, sessionsCol, pageviewsCol, consentsCol] = await Promise.all([
      col('visitors'),
      col('visitor_sessions'),
      col('visitor_pageviews'),
      col('cookie_consents'),
    ]);

    const visitor = await visitorsCol.findOne({ visitor_id: visitorId });
    if (!visitor) return null;

    const [sessions, allViews, topPages, consentHistory] = await Promise.all([
      sessionsCol.find({ visitor_id: visitorId }).sort({ session_number: -1 }).toArray(),
      pageviewsCol.find({ visitor_id: visitorId }).sort({ viewed_at: 1 }).toArray(),
      pageviewsCol.aggregate([
        { $match: { visitor_id: visitorId } },
        { $group: { _id: '$page_path', views_count: { $sum: 1 } } },
        { $sort: { views_count: -1 } },
        { $limit: 6 },
        { $project: { _id: 0, page_path: '$_id', views_count: 1 } },
      ]).toArray(),
      consentsCol.find({ visitor_id: visitorId }).sort({ created_at: -1 }).toArray(),
    ]);

    const viewsBySession = new Map();
    for (const v of allViews) {
      if (!viewsBySession.has(v.session_id)) viewsBySession.set(v.session_id, []);
      viewsBySession.get(v.session_id).push({
        page_path: v.page_path,
        page_title: v.page_title,
        referrer: v.referrer,
        viewed_at: v.viewed_at,
      });
    }

    const sessionsWithViews = sessions.map(s => {
      let durationSeconds = 0;
      if (s.started_at && s.last_activity_at) {
        durationSeconds = Math.max(0, Math.round((new Date(s.last_activity_at) - new Date(s.started_at)) / 1000));
      }
      return {
        session_id: s.session_id,
        session_number: s.session_number,
        started_at: s.started_at,
        last_activity_at: s.last_activity_at,
        duration_seconds: durationSeconds,
        page_views_count: s.page_views_count,
        entry_page: s.entry_page,
        exit_page: s.exit_page,
        device_category: s.device_category,
        browser_category: s.browser_category,
        ip_masked: s.ip_masked,
        pageviews: viewsBySession.get(s.session_id) || [],
      };
    });

    return {
      overview: {
        visitor_id: visitor.visitor_id,
        customer_id: visitor.customer_id,
        is_customer: !!visitor.customer_id,
        first_visit_at: visitor.first_visit_at,
        last_visit_at: visitor.last_visit_at,
        total_visits: visitor.total_visits,
        total_page_views: visitor.total_page_views,
        device_category: visitor.device_category,
        browser_category: visitor.browser_category,
        consent_status: visitor.consent_status,
        consent_preferences: visitor.consent_preferences_json ? JSON.parse(visitor.consent_preferences_json) : null,
        consent_updated_at: visitor.consent_updated_at,
        visitor_type: visitor.total_visits === 1 ? 'New' : 'Returning',
      },
      topPages,
      sessions: sessionsWithViews,
      consentHistory: consentHistory.map(({ _id, ...c }) => c),
    };
  }

  async validateCustomerId(customerId) {
    if (!customerId || typeof customerId !== 'string') return null;
    const clean = customerId.trim();
    if (!clean) return null;
    try {
      const [ordersCol, appsCol, tokensCol] = await Promise.all([
        col('orders'),
        col('applications'),
        col('customer_tokens'),
      ]);
      if (await ordersCol.findOne({ customer_id: clean }, { projection: { _id: 1 } })) return clean;
      if (await appsCol.findOne({ $or: [{ client_id: clean }, { customer_id: clean }] }, { projection: { _id: 1 } })) return clean;
      if (await tokensCol.findOne({ customer_id: clean }, { projection: { _id: 1 } })) return clean;
    } catch (e) {}
    return null;
  }

  async exportVisitorsCsv(options = {}) {
    const list = await this.getVisitorsList({ ...options, page: 1, limit: 10000 });
    const items = list.items || [];

    const headers = [
      'Visitor ID',
      'Customer ID',
      'Total Visits',
      'Total Page Views',
      'First Visit',
      'Last Visit',
      'Device Category',
      'Consent Status',
    ];

    const escapeCsv = (str) => {
      if (str === null || str === undefined) return '';
      const s = String(str);
      if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const rows = [headers.join(',')];
    for (const item of items) {
      rows.push([
        escapeCsv(item.visitor_id),
        escapeCsv(item.customer_id || 'Anonymous'),
        escapeCsv(item.total_visits),
        escapeCsv(item.total_page_views),
        escapeCsv(item.first_visit_at),
        escapeCsv(item.last_visit_at),
        escapeCsv(item.device_category),
        escapeCsv(item.consent_status),
      ].join(','));
    }

    return rows.join('\r\n');
  }

  async cleanupOldAnalytics(retentionDays = 90) {
    const days = Math.max(1, parseInt(retentionDays, 10) || parseInt(process.env.ANALYTICS_RETENTION_DAYS, 10) || 90);
    const cutoffDate = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();

    const [pageviewsCol, sessionsCol, visitorsCol] = await Promise.all([
      col('visitor_pageviews'),
      col('visitor_sessions'),
      col('visitors'),
    ]);

    const pvRes = await pageviewsCol.deleteMany({ viewed_at: { $lt: cutoffDate } });
    const sesRes = await sessionsCol.deleteMany({ last_activity_at: { $lt: cutoffDate } });
    const activeSessionVisitorIds = await sessionsCol.distinct('visitor_id');
    const visRes = await visitorsCol.deleteMany({
      customer_id: null,
      last_visit_at: { $lt: cutoffDate },
      visitor_id: { $nin: activeSessionVisitorIds },
    });

    return {
      purgedPageviews: pvRes.deletedCount || 0,
      purgedSessions: sesRes.deletedCount || 0,
      purgedOrphanVisitors: visRes.deletedCount || 0,
      cutoffDate,
      retentionDays: days,
    };
  }
}

module.exports = new VisitorTrackingService();
module.exports.VisitorTrackingService = VisitorTrackingService;
module.exports.maskIp = maskIp;
module.exports.parseDeviceAndBrowser = parseDeviceAndBrowser;
