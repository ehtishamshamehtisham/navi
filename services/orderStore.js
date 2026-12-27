const crypto = require('crypto');
const { col } = require('./mongo');
const { hashToken, safeCompareHashes, generateCapabilityToken } = require('./customerTokens');

/**
 * WebNavi Domain Order Storage (MongoDB Persisted)
 * Manages orders and concurrent locking with MongoDB storage.
 * Only SHA-256 hashes of capability tokens are persisted.
 */
class OrderStore {
  constructor() {
    this.locks = new Map();
  }

  _deserialize(doc) {
    if (!doc) return null;
    return {
      orderId: doc.order_id,
      customerId: doc.customer_id,
      ticketId: doc.ticket_id,
      domain: doc.domain,
      tld: doc.tld,
      registrant: doc.registrant || (doc.registrant_json ? JSON.parse(doc.registrant_json) : {}),
      regPeriodYears: doc.reg_period_years,
      regPrice: doc.reg_price,
      renewPrice: doc.renew_price,
      taxAmount: doc.tax_amount,
      taxNote: doc.tax_note,
      totalAmount: doc.total_amount,
      currency: doc.currency,
      paymentStatus: doc.payment_status,
      paymentMethod: doc.payment_method,
      status: doc.status,
      dnsStatus: doc.dns_status || (doc.zone_id ? (doc.status === 'ACTIVE' ? 'PENDING_APPROVAL' : 'NOT_STARTED') : 'NOT_STARTED'),
      registrarRef: doc.registrar_ref,
      zoneId: doc.zone_id,
      nameservers: Array.isArray(doc.nameservers)
        ? doc.nameservers
        : (doc.nameservers_json ? JSON.parse(doc.nameservers_json) : []),
      createdAt: doc.created_at,
      registeredAt: doc.registered_at,
      expiresAt: doc.expires_at,
      lastSyncedAt: doc.last_synced_at,
      idempotencyKey: doc.idempotency_key,
      orderTokenHash: doc.order_token_hash || (doc.secret_token ? hashToken(doc.secret_token) : null),
      wholesaleCost: doc.wholesale_cost || 0,
      approvalExpiresAt: doc.approval_expires_at || null,
      rejectionReason: doc.rejection_reason || null,
      logs: Array.isArray(doc.logs)
        ? doc.logs
        : (doc.logs_json ? JSON.parse(doc.logs_json) : []),
    };
  }

  _serialize(order) {
    return {
      order_id: order.orderId,
      customer_id: order.customerId,
      ticket_id: order.ticketId,
      domain: order.domain,
      tld: order.tld,
      registrant: order.registrant || {},
      reg_period_years: order.regPeriodYears || 1,
      reg_price: order.regPrice || 0,
      renew_price: order.renewPrice || 0,
      tax_amount: order.taxAmount || 0,
      tax_note: order.taxNote || '',
      total_amount: order.totalAmount || 0,
      currency: order.currency || 'INR',
      payment_status: order.paymentStatus || 'PENDING',
      payment_method: order.paymentMethod || 'Reseller Wallet Allocation',
      status: order.status || 'PENDING',
      dns_status: order.dnsStatus || 'NOT_STARTED',
      registrar_ref: order.registrarRef || null,
      zone_id: order.zoneId || null,
      nameservers: order.nameservers || [],
      created_at: order.createdAt || new Date().toISOString(),
      registered_at: order.registeredAt || null,
      expires_at: order.expiresAt || null,
      last_synced_at: order.lastSyncedAt || null,
      idempotency_key: order.idempotencyKey || null,
      logs: order.logs || [],
      order_token_hash: order.orderTokenHash || (order.secretToken ? hashToken(order.secretToken) : null),
      wholesale_cost: order.wholesaleCost || 0,
      approval_expires_at: order.approvalExpiresAt || null,
      rejection_reason: order.rejectionReason || null,
    };
  }

  acquireLock(key) {
    const existing = this.locks.get(key);
    const now = Date.now();
    if (existing && now - existing < 60000) {
      return false;
    }
    this.locks.set(key, now);
    return true;
  }

  releaseLock(key) {
    this.locks.delete(key);
  }

  async createOrder({
    customerId = null,
    ticketId = null,
    domain,
    registrant,
    regPeriodYears = 1,
    regPrice,
    renewPrice,
    taxAmount = 0,
    taxNote = '',
    totalAmount,
    currency = 'INR',
    paymentStatus = 'PENDING',
    paymentMethod = 'Reseller Wallet Allocation',
    idempotencyKey = null,
    nameservers = [],
    zoneId = null,
    dnsStatus = 'NOT_STARTED',
    orderToken = null,
    status = 'PENDING',
    approvalExpiresAt = null,
  }) {
    const cleanDomain = domain.trim().toLowerCase();
    const orderId = 'ORD-WN-' + Math.floor(10000 + Math.random() * 90000);
    const now = new Date();
    const rawOrderToken = orderToken || generateCapabilityToken();
    const orderTokenHash = hashToken(rawOrderToken);

    const order = {
      orderId,
      customerId: customerId || ('cust-' + crypto.randomBytes(4).toString('hex')),
      ticketId: ticketId || ('WN-' + Math.floor(10000 + Math.random() * 90000)),
      domain: cleanDomain,
      tld: '.' + cleanDomain.split('.').pop(),
      orderToken: rawOrderToken,
      orderTokenHash,
      registrant: {
        firstName: (registrant.firstName || '').trim(),
        lastName: (registrant.lastName || '').trim(),
        email: (registrant.email || '').trim().toLowerCase(),
        phone: (registrant.phone || '').trim(),
        address1: (registrant.address1 || '').trim(),
        address2: (registrant.address2 || '').trim(),
        city: (registrant.city || '').trim(),
        state: (registrant.state || '').trim(),
        postalCode: (registrant.postalCode || '').trim(),
        country: (registrant.country || 'IN').trim().toUpperCase(),
        orgName: (registrant.orgName || '').trim(),
        registrantType: registrant.registrantType || 'Individual',
      },
      regPeriodYears: parseInt(regPeriodYears, 10) || 1,
      regPrice: Number(regPrice),
      renewPrice: Number(renewPrice),
      taxAmount: Number(taxAmount) || 0,
      taxNote: taxNote || 'Wholesale registrar quote (Taxes zero-rated or pending registrar reconciliation)',
      totalAmount: Number(totalAmount),
      currency: currency || 'INR',
      paymentStatus,
      paymentMethod,
      status,
      dnsStatus: dnsStatus || 'NOT_STARTED',
      approvalExpiresAt,
      rejectionReason: null,
      registrarRef: null,
      zoneId: zoneId || null,
      nameservers: (Array.isArray(nameservers) && nameservers.length > 0) ? nameservers : [],
      createdAt: now.toISOString(),
      registeredAt: null,
      expiresAt: null,
      lastSyncedAt: null,
      idempotencyKey: idempotencyKey || ('idemp-' + crypto.randomBytes(8).toString('hex')),
      logs: [
        {
          timestamp: now.toISOString(),
          status: 'PENDING',
          message: `Order created for ${cleanDomain}. Amount: ${currency} ${totalAmount}. Waiting for confirmation and registry execution.`,
        },
      ],
    };

    const orders = await col('orders');
    await orders.insertOne(this._serialize(order));
    return order;
  }

  async getOrderById(orderId) {
    if (!orderId) return null;
    const orders = await col('orders');
    const doc = await orders.findOne({ order_id: orderId });
    return this._deserialize(doc);
  }

  async getOrderByDomain(domain) {
    if (!domain) return null;
    const clean = domain.trim().toLowerCase();
    const orders = await col('orders');
    const doc = await orders.findOne(
      { domain: { $regex: `^${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
      { sort: { created_at: -1 } }
    );
    return this._deserialize(doc);
  }

  async getOrdersByCustomerId(customerId) {
    if (!customerId) return [];
    const orders = await col('orders');
    const docs = await orders.find({ customer_id: customerId }).sort({ created_at: -1 }).toArray();
    return docs.map((d) => this._deserialize(d));
  }

  async getAllOrders() {
    const orders = await col('orders');
    const docs = await orders.find({}).sort({ created_at: -1 }).toArray();
    return docs.map((d) => this._deserialize(d));
  }

  async updateOrder(orderId, updates) {
    const existing = await this.getOrderById(orderId);
    if (!existing) return null;

    const merged = { ...existing, ...updates };
    const orders = await col('orders');
    const serialized = this._serialize(merged);
    delete serialized.created_at;

    await orders.updateOne(
      { order_id: orderId },
      { $set: serialized }
    );

    return merged;
  }

  async validateOrderToken(orderId, rawToken) {
    if (!orderId || !rawToken || typeof rawToken !== 'string') return false;
    const clean = rawToken.trim();

    const order = await this.getOrderById(orderId);
    if (!order) return false;

    if (clean.toLowerCase() === order.orderId.toLowerCase()) return false;
    if (order.customerId && clean.toLowerCase() === order.customerId.toLowerCase()) return false;
    if (order.registrant && order.registrant.email && clean.toLowerCase() === order.registrant.email.toLowerCase()) return false;
    if (order.registrant && order.registrant.phone && clean === order.registrant.phone.trim()) return false;

    if (!order.orderTokenHash) return false;
    const candidateHash = hashToken(clean);
    return safeCompareHashes(candidateHash, order.orderTokenHash);
  }

  async addLog(orderId, status, message) {
    const existing = await this.getOrderById(orderId);
    if (!existing) return null;

    const logs = existing.logs || [];
    logs.push({
      timestamp: new Date().toISOString(),
      status,
      message,
    });

    await this.updateOrder(orderId, { logs });
    return this.getOrderById(orderId);
  }
}

const orderStore = new OrderStore();
module.exports = orderStore;
module.exports.OrderStore = OrderStore;
