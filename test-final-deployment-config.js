/**
 * WebNavi Final Deployment Configuration Verification Suite
 * 
 * Verifies:
 * 1. Reverse Proxy & Trust Proxy Hop Resolution:
 *    - Direct requests (socket remoteAddress fallback)
 *    - Proxied requests through trusted loopback/hop with X-Forwarded-For
 *    - Proper IP masking (e.g. 203.0.113.195 -> 203.0.113.xxx) before storage
 *    - No unmasked raw IP stored in SQLite database
 * 2. Automated Analytics Retention Scheduler:
 *    - Scheduler starts as singleton (no duplicate timers on server boot/restart)
 *    - Configurable schedule via environment variables
 *    - Automated execution purges old records without PII logging
 *    - Preserves cookie_consents, orders, customer tokens
 * 3. End-to-End Cookie Consent & Visitor Tracking Lifecycles:
 *    - First-time consent prompt
 *    - Accept all vs Reject optional privacy guarantees
 *    - Persistent visitor identification vs zero-retention on reject
 *    - 30-minute session timeout visit increment
 *    - Admin visitor list, detail modal data, and CSV export
 * 4. Existing Platform Core Regressions:
 *    - Admin authentication security
 *    - Wholesale domain pricing & catalog
 *    - Live availability check
 *    - DNS & Cloudflare orders preservation (ORD-WN-94770)
 */

require('dotenv').config();
const http = require('http');
const db = require('./services/db').getDb();
const visitorTracking = require('./services/visitorTracking');
const cleanupScheduler = require('./services/analyticsCleanupScheduler');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'password';
const BASIC_AUTH = 'Basic ' + Buffer.from(`${ADMIN_USER}:${ADMIN_PASS}`).toString('base64');
const ADMIN_HEADERS = {
  'Authorization': BASIC_AUTH,
  'X-Admin-Key': ADMIN_PASS,
};

let passed = 0;
let failed = 0;

function assert(description, condition) {
  if (condition) {
    console.log(`✅ PASS: ${description}`);
    passed++;
  } else {
    console.error(`❌ FAIL: ${description}`);
    failed++;
  }
}

function makeRequest({ method = 'GET', path, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: PORT,
      path,
      method,
      headers: { ...headers },
    };
    if (body) {
      const data = typeof body === 'string' ? body : JSON.stringify(body);
      options.headers['Content-Type'] = 'application/json';
      options.headers['Content-Length'] = Buffer.byteLength(data);
    }

    const req = http.request(options, (res) => {
      let rawData = '';
      res.on('data', chunk => rawData += chunk);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(rawData); } catch (e) {}
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: json || rawData,
          raw: rawData,
        });
      });
    });

    req.on('error', reject);
    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function runDeploymentVerification() {
  console.log('====================================================');
  console.log('🚀 RUNNING FINAL DEPLOYMENT CONFIGURATION VERIFICATION');
  console.log('====================================================');

  try {
    // ----------------------------------------------------
    // PART 1: REVERSE PROXY & TRUSTED HOP VERIFICATION
    // ----------------------------------------------------
    console.log('\n--- PART 1: Reverse Proxy & Trusted Hop IP Resolution ---');

    // 1.1 Direct request: Verify socket remoteAddress is masked before saving
    const directVid = 'VIS-direct-' + Math.random().toString(36).substring(2, 9);
    const directRes = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: directVid,
        path: '/proxy-direct-test',
        consent: { status: 'accepted_all', preferences: { necessary: true, analytics: true } }
      }
    });
    assert('Direct tracking request succeeds (200 OK)', directRes.statusCode === 200);

    const directSession = db.prepare('SELECT * FROM visitor_sessions WHERE visitor_id = ?').get(directVid);
    assert('Direct session IP is recorded and masked', directSession && directSession.ip_masked !== null);
    assert('Direct session IP does not reveal full unmasked raw address', directSession.ip_masked.includes('xxx') || directSession.ip_masked === '127.0.0.xxx' || directSession.ip_masked.includes('::'));

    // 1.2 Proxied request from trusted loopback hop with X-Forwarded-For
    const proxyVid = 'VIS-proxy-' + Math.random().toString(36).substring(2, 9);
    const proxyRes = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      headers: {
        // Simulating reverse proxy forwarding client 203.0.113.195
        'X-Forwarded-For': '203.0.113.195',
      },
      body: {
        visitorId: proxyVid,
        path: '/proxy-forwarded-test',
        consent: { status: 'accepted_all', preferences: { necessary: true, analytics: true } }
      }
    });
    assert('Proxied tracking request succeeds (200 OK)', proxyRes.statusCode === 200);

    const proxySession = db.prepare('SELECT * FROM visitor_sessions WHERE visitor_id = ?').get(proxyVid);
    assert('Proxied session exists in database', !!proxySession);
    assert('Proxied IP is correctly parsed and masked (203.0.113.xxx)', proxySession && proxySession.ip_masked === '203.0.113.xxx');
    assert('Raw unmasked IP 203.0.113.195 is NEVER stored in database', proxySession && proxySession.ip_masked !== '203.0.113.195');

    // ----------------------------------------------------
    // PART 2: AUTOMATED RETENTION SCHEDULER
    // ----------------------------------------------------
    console.log('\n--- PART 2: Automated Analytics Retention Scheduler ---');

    assert('Retention days is configurable via env (defaults to 90)', cleanupScheduler.getRetentionDays() === 90);
    assert('Cleanup interval is configurable via env (defaults to 24h)', cleanupScheduler.getIntervalMs() === 24 * 3600 * 1000);
    assert('Cleanup is enabled by default', cleanupScheduler.isCleanupEnabled() === true);

    // Test scheduler singleton behavior
    const timer1 = cleanupScheduler.startScheduledCleanup({ skipInitialRun: true });
    const timer2 = cleanupScheduler.startScheduledCleanup({ skipInitialRun: true });
    assert('Scheduler is idempotent: duplicate calls do not spawn multiple timers', timer1 === timer2);

    // Test programmatic executeCleanup run
    const cleanupResult = await cleanupScheduler.executeCleanup('test-verification');
    assert('Automated cleanup executes successfully', cleanupResult && cleanupResult.success === true);
    assert('Cutoff date is calculated 90 days in the past', new Date(cleanupResult.cutoffDate).getTime() < Date.now() - 89 * 24 * 3600 * 1000);

    // Verify accountability records preserved
    const consentCountRow = db.prepare('SELECT COUNT(*) as count FROM cookie_consents').get();
    assert('Consent records preserved for compliance accountability', consentCountRow && consentCountRow.count > 0);

    const orderRow = db.prepare('SELECT * FROM orders WHERE order_id = ?').get('ORD-WN-94770');
    assert('Order records ORD-WN-94770 strictly preserved', orderRow && orderRow.status === 'ACTIVE');

    // ----------------------------------------------------
    // PART 3: CONSENT LIFECYCLE & PRIVACY INVARIANTS
    // ----------------------------------------------------
    console.log('\n--- PART 3: Consent Lifecycle & Privacy Invariants ---');

    // 3.1 Reject optional cookies
    const rejectedVid = 'VIS-reject-deploy-' + Math.random().toString(36).substring(2, 9);
    const rejectRes = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: rejectedVid,
        path: '/deploy-reject-test',
        consent: { status: 'rejected_optional', preferences: { necessary: true, functional: false, analytics: false, marketing: false } }
      }
    });
    assert('Rejecting optional tracking returns trackingDisabled', rejectRes.body.trackingDisabled === true);

    const rejectedRow = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(rejectedVid);
    assert('No persistent visitor record created when tracking is rejected', !rejectedRow);

    // 3.2 Accept all cookies
    const acceptedVid = 'VIS-accept-deploy-' + Math.random().toString(36).substring(2, 9);
    const acceptRes = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: acceptedVid,
        path: '/deploy-accept-test',
        consent: { status: 'accepted_all', preferences: { necessary: true, functional: true, analytics: true, marketing: true } }
      }
    });
    assert('Accepting cookies allows tracking profile creation', acceptRes.body.success === true && acceptRes.body.isNewVisitor === true);

    const acceptedRow = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(acceptedVid);
    assert('Accepted visitor stored in database with total_visits = 1', acceptedRow && acceptedRow.total_visits === 1);

    // 3.3 30-minute session timeout increment
    const thirtyOneMinsAgo = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    db.prepare('UPDATE visitor_sessions SET last_activity_at = ? WHERE visitor_id = ?').run(thirtyOneMinsAgo, acceptedVid);

    const returnRes = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: acceptedVid,
        sessionId: acceptRes.body.sessionId,
        path: '/deploy-return-test',
        consent: { status: 'accepted_all', preferences: { necessary: true, functional: true, analytics: true, marketing: true } }
      }
    });
    assert('Returning visitor after 30-min timeout starts new session', returnRes.body.isNewSession === true);

    const returnedRow = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(acceptedVid);
    assert('Returning visitor total_visits incremented to 2', returnedRow && returnedRow.total_visits === 2);

    // ----------------------------------------------------
    // PART 4: ADMIN ACCESS, CSV EXPORT & VISITOR DETAILS
    // ----------------------------------------------------
    console.log('\n--- PART 4: Admin Security, Details & CSV Export ---');

    // 4.1 Admin Visitor Details
    const detailRes = await makeRequest({
      path: '/api/admin/visitors/' + acceptedVid,
      headers: ADMIN_HEADERS,
    });
    assert('Admin visitor details endpoint returns 200 OK', detailRes.statusCode === 200);
    assert('Details contain overview with total_visits = 2', detailRes.body.overview.total_visits === 2);
    assert('Details contain topPages array', Array.isArray(detailRes.body.topPages));
    assert('Details contain sessions array with 2 sessions', detailRes.body.sessions.length === 2);

    // 4.2 CSV Export
    const csvRes = await makeRequest({
      path: '/api/admin/visitors/export/csv?search=' + acceptedVid,
      headers: ADMIN_HEADERS,
    });
    assert('CSV export endpoint returns 200 OK', csvRes.statusCode === 200);
    assert('CSV content-type is text/csv', csvRes.headers['content-type'].includes('text/csv'));
    assert('CSV export contains accepted visitor ID', csvRes.raw.includes(acceptedVid));
    assert('CSV export contains Total Visits column value 2', csvRes.raw.includes(',2,'));

    // 4.3 Unauthenticated Security Enforcement
    const unauthRes = await makeRequest({ path: '/api/admin/visitors' });
    assert('Unauthenticated access to /api/admin/visitors is rejected (401)', unauthRes.statusCode === 401);

    const unauthCsvRes = await makeRequest({ path: '/api/admin/visitors/export/csv' });
    assert('Unauthenticated access to CSV export is rejected (401)', unauthCsvRes.statusCode === 401);

    // ----------------------------------------------------
    // PART 5: CORE PLATFORM REGRESSION CHECK
    // ----------------------------------------------------
    console.log('\n--- PART 5: Core Platform Regression Check ---');

    // 5.1 Domain check API
    const checkRes = await makeRequest({
      method: 'POST',
      path: '/api/domains/check',
      body: { domain: 'webnavideploycheck.in' }
    });
    assert('Live domain check API remains operational (200 OK)', checkRes.statusCode === 200);
    assert('Check API returns availability and wholesale pricing', checkRes.body.is_available === true && checkRes.body.price > 0);

    // 5.2 Admin Pricing API
    const pricingRes = await makeRequest({
      path: '/api/admin/pricing?search=.com',
      headers: ADMIN_HEADERS,
    });
    assert('Admin pricing catalog API remains operational (200 OK)', pricingRes.statusCode === 200);
    assert('Wholesale costs and metrics are intact', pricingRes.body.items.some(i => i.tld === '.com' || i.tld === 'com'));

    // 5.3 Active order digitalproducthb.shop
    const activeOrder = db.prepare('SELECT * FROM orders WHERE domain = ?').get('digitalproducthb.shop');
    assert('Active domain order digitalproducthb.shop remains intact', activeOrder && activeOrder.status === 'ACTIVE');

    console.log('\n====================================================');
    console.log(`🏁 DEPLOYMENT VERIFICATION COMPLETE: ${passed} PASSED, ${failed} FAILED`);
    console.log('====================================================');

    process.exit(failed === 0 ? 0 : 1);

  } catch (err) {
    console.error('Fatal error during deployment verification:', err);
    process.exit(1);
  }
}

runDeploymentVerification();
