const { col } = require('./mongo');

/**
 * WebNavi DNS Zone Store (MongoDB Persisted)
 * Manages Cloudflare DNS zones with persistent MongoDB storage.
 */
class DnsStore {
  _deserialize(doc) {
    if (!doc) return null;
    const cachedRecords = Array.isArray(doc.cached_records)
      ? doc.cached_records
      : (doc.cached_records_json ? JSON.parse(doc.cached_records_json) : []);
    return {
      domain: doc.domain,
      zoneId: doc.zone_id,
      orderId: doc.order_id,
      customerId: doc.customer_id,
      status: doc.status,
      nameServers: Array.isArray(doc.nameservers)
        ? doc.nameservers
        : (doc.nameservers_json ? JSON.parse(doc.nameservers_json) : []),
      registrarNameServers: Array.isArray(doc.registrar_nameservers)
        ? doc.registrar_nameservers
        : (doc.registrar_nameservers_json ? JSON.parse(doc.registrar_nameservers_json) : []),
      nameserversSubmittedToRegistrar: Boolean(doc.nameservers_submitted_to_registrar),
      nameserverApprovalStatus: doc.nameserver_approval_status,
      approvalStatus: doc.approval_status,
      requestDate: doc.request_date,
      lastVerificationTime: doc.last_verification_time,
      latestRegistrarResponse: doc.latest_registrar_response !== undefined
        ? doc.latest_registrar_response
        : (doc.latest_registrar_response_json ? JSON.parse(doc.latest_registrar_response_json) : null),
      verificationFailCount: doc.verification_fail_count || 0,
      createdAt: doc.created_at,
      lastSyncedAt: doc.last_synced_at,
      cachedRecords,
      notifications: Array.isArray(doc.notifications)
        ? doc.notifications
        : (doc.notifications_json ? JSON.parse(doc.notifications_json) : []),
      logs: Array.isArray(doc.logs)
        ? doc.logs
        : (doc.logs_json ? JSON.parse(doc.logs_json) : []),
      recordsCount: cachedRecords.length,
    };
  }

  _serialize(zone) {
    return {
      domain: zone.domain.trim().toLowerCase(),
      zone_id: zone.zoneId || null,
      order_id: zone.orderId || null,
      customer_id: zone.customerId || null,
      status: zone.status || 'pending',
      nameservers: zone.nameServers || [],
      registrar_nameservers: zone.registrarNameServers || [],
      nameservers_submitted_to_registrar: Boolean(zone.nameserversSubmittedToRegistrar),
      nameserver_approval_status: zone.nameserverApprovalStatus || 'none',
      approval_status: zone.approvalStatus || 'NOT_SUBMITTED',
      request_date: zone.requestDate || null,
      last_verification_time: zone.lastVerificationTime || null,
      latest_registrar_response: zone.latestRegistrarResponse || null,
      verification_fail_count: zone.verificationFailCount || 0,
      created_at: zone.createdAt || new Date().toISOString(),
      last_synced_at: zone.lastSyncedAt || new Date().toISOString(),
      cached_records: zone.cachedRecords || [],
      notifications: zone.notifications || [],
      logs: zone.logs || [],
    };
  }

  async getAllZones() {
    const zones = await col('dns_zones');
    const docs = await zones.find({}).sort({ created_at: -1 }).toArray();
    return docs.map((d) => this._deserialize(d));
  }

  async getZoneByDomain(domain) {
    if (!domain) return null;
    const clean = domain.trim().toLowerCase();
    const zones = await col('dns_zones');
    const doc = await zones.findOne({ domain: clean });
    return this._deserialize(doc);
  }

  async getZoneById(zoneId) {
    if (!zoneId) return null;
    const zones = await col('dns_zones');
    const doc = await zones.findOne({ zone_id: zoneId });
    return this._deserialize(doc);
  }

  async getZonesByCustomerId(customerId) {
    if (!customerId) return [];
    const zones = await col('dns_zones');
    const docs = await zones.find({ customer_id: customerId }).sort({ created_at: -1 }).toArray();
    return docs.map((d) => this._deserialize(d));
  }

  async upsertZone({
    zoneId,
    domain,
    orderId = null,
    customerId = null,
    status = 'pending',
    nameServers = [],
    nameserversSubmittedToRegistrar = false,
    nameserverApprovalStatus = 'none',
    approvalStatus = 'NOT_SUBMITTED',
    registrarNameServers = [],
    requestDate = null,
    lastVerificationTime = null,
    latestRegistrarResponse = null,
    verificationFailCount = 0,
  }) {
    const cleanDomain = domain.trim().toLowerCase();
    const existing = await this.getZoneByDomain(cleanDomain);
    const now = new Date().toISOString();

    const record = {
      zoneId: zoneId || (existing ? existing.zoneId : `cf-zone-${Date.now()}`),
      domain: cleanDomain,
      orderId: orderId || (existing ? existing.orderId : null),
      customerId: customerId || (existing ? existing.customerId : null),
      status: status || (existing ? existing.status : 'pending'),
      nameServers: (nameServers && nameServers.length > 0) ? nameServers : (existing ? existing.nameServers : []),
      registrarNameServers: (registrarNameServers && registrarNameServers.length > 0) ? registrarNameServers : (existing ? (existing.registrarNameServers || []) : []),
      nameserversSubmittedToRegistrar: nameserversSubmittedToRegistrar ?? (existing ? existing.nameserversSubmittedToRegistrar : false),
      nameserverApprovalStatus: nameserverApprovalStatus || (existing ? existing.nameserverApprovalStatus : 'none'),
      approvalStatus: approvalStatus || (existing ? existing.approvalStatus : 'NOT_SUBMITTED'),
      requestDate: requestDate || (existing ? existing.requestDate : null),
      lastVerificationTime: lastVerificationTime || (existing ? existing.lastVerificationTime : null),
      latestRegistrarResponse: latestRegistrarResponse || (existing ? existing.latestRegistrarResponse : null),
      verificationFailCount: verificationFailCount != null ? verificationFailCount : (existing ? (existing.verificationFailCount || 0) : 0),
      createdAt: existing ? existing.createdAt : now,
      lastSyncedAt: now,
      cachedRecords: existing ? existing.cachedRecords : [],
      notifications: existing ? (existing.notifications || []) : [],
      logs: existing ? existing.logs : [
        {
          timestamp: now,
          action: 'ZONE_CREATED',
          message: `Cloudflare DNS zone tracked for domain "${cleanDomain}".`,
        },
      ],
    };

    const zones = await col('dns_zones');
    await zones.updateOne(
      { domain: cleanDomain },
      { $set: this._serialize(record) },
      { upsert: true }
    );

    return record;
  }

  async updateZone(domain, updates) {
    const existing = await this.getZoneByDomain(domain);
    if (!existing) return null;

    const merged = { ...existing, ...updates, lastSyncedAt: new Date().toISOString() };
    const cleanDomain = merged.domain.trim().toLowerCase();
    const zones = await col('dns_zones');
    const serialized = this._serialize(merged);
    delete serialized.created_at;

    await zones.updateOne(
      { domain: cleanDomain },
      { $set: serialized }
    );

    return merged;
  }

  async addNotification(domain, notif) {
    const zone = await this.getZoneByDomain(domain);
    if (!zone) return null;

    const notifications = zone.notifications || [];
    const notification = {
      id: notif.id || `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: notif.type || 'INFO',
      title: notif.title || 'Notification',
      message: notif.message || '',
      timestamp: notif.timestamp || new Date().toISOString(),
      target: notif.target || 'both',
      read: Boolean(notif.read),
    };
    notifications.unshift(notification);

    await this.updateZone(domain, { notifications });
    return notification;
  }

  async getNotifications(domain, target = null) {
    const zone = await this.getZoneByDomain(domain);
    if (!zone) return [];
    let list = zone.notifications || [];
    if (target) {
      list = list.filter((n) => n.target === 'both' || n.target === target);
    }
    return list;
  }

  async addLog(domain, action, message) {
    const zone = await this.getZoneByDomain(domain);
    if (!zone) return null;

    const logs = zone.logs || [];
    logs.push({
      timestamp: new Date().toISOString(),
      action,
      message,
    });

    await this.updateZone(domain, { logs });
    return this.getZoneByDomain(domain);
  }
}

const dnsStore = new DnsStore();
module.exports = dnsStore;
module.exports.DnsStore = DnsStore;
