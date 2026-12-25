/**
 * WebNavi Customer Store & Authentication Service (MongoDB Persisted)
 *
 * Production-ready customer management:
 * - Hashed passwords via bcrypt (12 rounds) - never stored plain-text
 * - Email normalization & unique constraints
 * - Server-side session tracking with HttpOnly cookies
 * - Single-use cryptographic password reset & verification tokens (SHA-256 hashed)
 * - Strict isolation from Admin credentials and permissions
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { col } = require('./mongo');
const emailService = require('./emailService');

class CustomerStore {
  normalizeEmail(email) {
    if (!email || typeof email !== 'string') return '';
    return email.trim().toLowerCase();
  }

  generateCustomerId() {
    return 'CUST-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  }

  hashPassword(password) {
    if (!password || typeof password !== 'string' || password.length < 8) {
      throw new Error('Password must be at least 8 characters in length.');
    }
    const rounds = process.env.BCRYPT_ROUNDS ? parseInt(process.env.BCRYPT_ROUNDS, 10) : 12;
    return bcrypt.hashSync(password, rounds);
  }

  verifyPassword(password, hash) {
    if (!password || !hash) return false;
    try {
      return bcrypt.compareSync(password, hash);
    } catch (e) {
      return false;
    }
  }

  _stripMongoId(doc, includePassword = false) {
    if (!doc) return null;
    const { _id, ...rest } = doc;
    if (!includePassword) {
      const { password_hash, ...safe } = rest;
      return safe;
    }
    return rest;
  }

  async findByEmail(email, includePassword = false) {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail) return null;
    const customers = await col('customers');
    const doc = await customers.findOne({ email: cleanEmail });
    return this._stripMongoId(doc, includePassword);
  }

  async findById(id, includePassword = false) {
    if (!id || typeof id !== 'string') return null;
    const customers = await col('customers');
    const doc = await customers.findOne({ id: id.trim() });
    return this._stripMongoId(doc, includePassword);
  }

  async createCustomer({ fullName, email, phone = '', password, accountStatus = 'PENDING_VERIFICATION', autoSendVerification = true }) {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !cleanEmail.includes('@')) {
      const err = new Error('A valid email address is required.');
      err.code = 'INVALID_EMAIL';
      err.statusCode = 400;
      throw err;
    }

    if (!fullName || typeof fullName !== 'string' || !fullName.trim()) {
      const err = new Error('Full name is required.');
      err.code = 'INVALID_NAME';
      err.statusCode = 400;
      throw err;
    }

    if (!password || typeof password !== 'string' || password.length < 8) {
      const err = new Error('Password must be at least 8 characters in length.');
      err.code = 'INVALID_PASSWORD';
      err.statusCode = 400;
      throw err;
    }

    const existing = await this.findByEmail(cleanEmail);
    if (existing) {
      const err = new Error(`An account with email "${cleanEmail}" already exists. Please sign in.`);
      err.code = 'ACCOUNT_EXISTS';
      err.statusCode = 409;
      throw err;
    }

    const customerId = this.generateCustomerId();
    const passwordHash = this.hashPassword(password);
    const nowIso = new Date().toISOString();
    const initialStatus = accountStatus || 'PENDING_VERIFICATION';

    const customers = await col('customers');
    await customers.insertOne({
      id: customerId,
      full_name: fullName.trim(),
      email: cleanEmail,
      phone: phone ? phone.trim() : '',
      password_hash: passwordHash,
      account_status: initialStatus,
      email_verified_at: null,
      last_login_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });

    const tokenRes = await this.createEmailVerificationToken(customerId);

    if (autoSendVerification && initialStatus === 'PENDING_VERIFICATION') {
      try {
        await emailService.sendVerificationEmail({
          id: customerId,
          full_name: fullName.trim(),
          email: cleanEmail,
        }, tokenRes.rawToken);
      } catch (e) {
        console.warn('[CustomerStore] Verification dispatch notice:', e.message);
      }
    }

    return {
      id: customerId,
      full_name: fullName.trim(),
      fullName: fullName.trim(),
      email: cleanEmail,
      phone: phone ? phone.trim() : '',
      account_status: initialStatus,
      accountStatus: initialStatus,
      email_verified_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      verificationToken: process.env.NODE_ENV !== 'production' ? tokenRes.rawToken : undefined,
    };
  }

  async createEmailVerificationToken(customerId) {
    if (!customerId) throw new Error('Customer ID is required.');

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = Date.now();
    const expiresAt = new Date(now + 24 * 3600 * 1000).toISOString();
    const nowIso = new Date(now).toISOString();

    const tokens = await col('email_verification_tokens');
    await tokens.updateMany(
      { customer_id: customerId, used_at: null },
      { $set: { used_at: nowIso } }
    );

    await tokens.insertOne({
      customer_id: customerId,
      token_hash: tokenHash,
      expires_at: expiresAt,
      used_at: null,
      created_at: nowIso,
    });

    return { rawToken, tokenHash, expiresAt };
  }

  async verifyEmailToken(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') {
      const err = new Error('Invalid or missing email verification token.');
      err.code = 'INVALID_TOKEN';
      err.statusCode = 400;
      throw err;
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
    const tokens = await col('email_verification_tokens');
    const record = await tokens.findOne({ token_hash: tokenHash });

    if (!record) {
      const err = new Error('Invalid or unrecognized verification token.');
      err.code = 'INVALID_TOKEN';
      err.statusCode = 400;
      throw err;
    }

    if (record.used_at) {
      const err = new Error('This verification link has already been used. Please sign in to your account.');
      err.code = 'TOKEN_ALREADY_USED';
      err.statusCode = 400;
      throw err;
    }

    const nowIso = new Date().toISOString();
    if (record.expires_at <= nowIso) {
      const err = new Error('This verification link has expired (24-hour limit). Please request a new verification link.');
      err.code = 'TOKEN_EXPIRED';
      err.statusCode = 400;
      throw err;
    }

    await tokens.updateOne({ _id: record._id }, { $set: { used_at: nowIso } });

    const customers = await col('customers');
    await customers.updateOne(
      { id: record.customer_id },
      {
        $set: {
          account_status: 'ACTIVE',
          email_verified_at: nowIso,
          updated_at: nowIso,
        },
      }
    );

    const updatedCustomer = await this.findById(record.customer_id);

    return {
      success: true,
      message: 'Email address verified successfully. Your WebNavi customer account is now fully active.',
      customer: updatedCustomer,
    };
  }

  async resendVerificationEmail(email) {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !cleanEmail.includes('@')) {
      const err = new Error('Valid email address is required.');
      err.code = 'INVALID_EMAIL';
      err.statusCode = 400;
      throw err;
    }

    const customer = await this.findByEmail(cleanEmail);
    if (!customer) {
      return {
        success: true,
        message: 'If an unverified account with that email exists, a verification link has been sent.',
      };
    }

    if (customer.email_verified_at && customer.account_status === 'ACTIVE') {
      return {
        success: true,
        alreadyVerified: true,
        message: 'This account has already been verified. Please sign in.',
      };
    }

    const tokenRes = await this.createEmailVerificationToken(customer.id);
    await emailService.sendVerificationEmail(customer, tokenRes.rawToken);

    return {
      success: true,
      message: 'A new verification link has been sent to your email address.',
      verificationToken: process.env.NODE_ENV !== 'production' ? tokenRes.rawToken : undefined,
    };
  }

  async authenticate(email, password) {
    const cleanEmail = this.normalizeEmail(email);
    if (!cleanEmail || !password) return null;

    const customerWithHash = await this.findByEmail(cleanEmail, true);
    if (!customerWithHash) return null;

    if (customerWithHash.account_status === 'SUSPENDED' || customerWithHash.account_status === 'DISABLED') {
      const err = new Error('This account has been suspended. Please contact WebNavi support.');
      err.code = 'ACCOUNT_DISABLED';
      err.statusCode = 403;
      throw err;
    }

    const isValid = this.verifyPassword(password, customerWithHash.password_hash);
    if (!isValid) return null;

    const nowIso = new Date().toISOString();
    const customers = await col('customers');
    await customers.updateOne(
      { id: customerWithHash.id },
      { $set: { last_login_at: nowIso, updated_at: nowIso } }
    );

    const { password_hash, ...safeCustomer } = customerWithHash;
    safeCustomer.last_login_at = nowIso;
    return safeCustomer;
  }

  async createSession(customerId, { ip = '', userAgent = '', rememberMe = false } = {}) {
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const sessionTokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');
    const now = Date.now();
    const durationDays = rememberMe ? 30 : 1;
    const expiresAt = new Date(now + durationDays * 24 * 3600 * 1000).toISOString();
    const nowIso = new Date(now).toISOString();

    const sessions = await col('customer_sessions');
    await sessions.insertOne({
      session_id: sessionToken,
      session_token_hash: sessionTokenHash,
      customer_id: customerId,
      created_at: nowIso,
      expires_at: expiresAt,
      last_activity_at: nowIso,
      ip_masked: ip ? ip.substring(0, 45) : '',
      user_agent: userAgent ? userAgent.substring(0, 255) : '',
    });

    return {
      token: sessionToken,
      expiresAt,
      durationDays,
    };
  }

  async validateSession(sessionToken) {
    if (!sessionToken || typeof sessionToken !== 'string') return null;

    const clean = sessionToken.trim();
    const nowIso = new Date().toISOString();
    const sessions = await col('customer_sessions');
    const session = await sessions.findOne({
      session_id: clean,
      expires_at: { $gt: nowIso },
    });

    if (!session) return null;

    const customer = await this.findById(session.customer_id);
    if (!customer) return null;

    if (customer.account_status === 'SUSPENDED' || customer.account_status === 'DISABLED') {
      await this.revokeSession(sessionToken);
      return null;
    }

    await sessions.updateOne(
      { session_id: session.session_id },
      { $set: { last_activity_at: nowIso } }
    );

    return {
      id: customer.id,
      full_name: customer.full_name,
      fullName: customer.full_name,
      email: customer.email,
      phone: customer.phone,
      account_status: customer.account_status,
      accountStatus: customer.account_status,
      email_verified_at: customer.email_verified_at,
      emailVerifiedAt: customer.email_verified_at,
      created_at: customer.created_at,
      createdAt: customer.created_at,
      sessionId: session.session_id,
      expiresAt: session.expires_at,
    };
  }

  async revokeSession(sessionToken) {
    if (!sessionToken) return;
    const sessions = await col('customer_sessions');
    await sessions.deleteOne({ session_id: sessionToken.trim() });
  }

  async revokeAllCustomerSessions(customerId) {
    if (!customerId) return;
    const sessions = await col('customer_sessions');
    await sessions.deleteMany({ customer_id: customerId });
  }

  async updateProfile(customerId, { fullName, phone }) {
    const customer = await this.findById(customerId);
    if (!customer) throw new Error('Customer account not found.');

    const cleanName = (fullName && typeof fullName === 'string') ? fullName.trim() : customer.full_name;
    const cleanPhone = (phone !== undefined && typeof phone === 'string') ? phone.trim() : customer.phone;
    const nowIso = new Date().toISOString();

    const customers = await col('customers');
    await customers.updateOne(
      { id: customerId },
      { $set: { full_name: cleanName, phone: cleanPhone, updated_at: nowIso } }
    );

    return this.findById(customerId);
  }

  async changePassword(customerId, currentPassword, newPassword) {
    const customerWithHash = await this.findById(customerId, true);
    if (!customerWithHash) throw new Error('Customer account not found.');

    const isMatch = this.verifyPassword(currentPassword, customerWithHash.password_hash);
    if (!isMatch) {
      const err = new Error('Current password does not match.');
      err.code = 'INVALID_PASSWORD';
      err.statusCode = 400;
      throw err;
    }

    if (!newPassword || newPassword.length < 8) {
      const err = new Error('New password must be at least 8 characters long.');
      err.code = 'INVALID_NEW_PASSWORD';
      err.statusCode = 400;
      throw err;
    }

    const newHash = this.hashPassword(newPassword);
    const nowIso = new Date().toISOString();

    const customers = await col('customers');
    await customers.updateOne(
      { id: customerId },
      { $set: { password_hash: newHash, updated_at: nowIso } }
    );

    await this.revokeAllCustomerSessions(customerId);
    return true;
  }

  async createPasswordResetToken(email) {
    const cleanEmail = this.normalizeEmail(email);
    const customer = await this.findByEmail(cleanEmail);

    if (!customer) {
      return {
        success: true,
        emailSent: false,
        message: 'If an account with that email exists, reset instructions have been sent.',
      };
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = Date.now();
    const expiresAt = new Date(now + 3600 * 1000).toISOString();
    const nowIso = new Date(now).toISOString();

    const resets = await col('password_resets');
    await resets.updateMany(
      { customer_id: customer.id, used_at: null },
      { $set: { used_at: nowIso } }
    );

    await resets.insertOne({
      customer_id: customer.id,
      token_hash: tokenHash,
      expires_at: expiresAt,
      used_at: null,
      created_at: nowIso,
    });

    try {
      await emailService.sendPasswordResetEmail(customer, rawToken);
    } catch (e) {
      console.warn('[CustomerStore] Password reset dispatch notice:', e.message);
    }

    return {
      success: true,
      emailSent: true,
      provider: emailService.getProviderStatus().provider,
      message: 'If an account with that email exists, reset instructions have been sent.',
      resetToken: process.env.NODE_ENV !== 'production' ? rawToken : undefined,
    };
  }

  async resetPasswordWithToken(rawToken, newPassword) {
    if (!rawToken || typeof rawToken !== 'string') {
      const err = new Error('Invalid or missing password reset token.');
      err.code = 'INVALID_TOKEN';
      err.statusCode = 400;
      throw err;
    }

    if (!newPassword || newPassword.length < 8) {
      const err = new Error('New password must be at least 8 characters long.');
      err.code = 'INVALID_PASSWORD';
      err.statusCode = 400;
      throw err;
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
    const nowIso = new Date().toISOString();

    const resets = await col('password_resets');
    const record = await resets.findOne({
      token_hash: tokenHash,
      used_at: null,
      expires_at: { $gt: nowIso },
    });

    if (!record) {
      const err = new Error('Password reset token is invalid, expired, or has already been used.');
      err.code = 'TOKEN_EXPIRED';
      err.statusCode = 400;
      throw err;
    }

    const newHash = this.hashPassword(newPassword);

    await resets.updateOne({ _id: record._id }, { $set: { used_at: nowIso } });

    const customers = await col('customers');
    await customers.updateOne(
      { id: record.customer_id },
      { $set: { password_hash: newHash, updated_at: nowIso } }
    );

    await this.revokeAllCustomerSessions(record.customer_id);

    return {
      success: true,
      message: 'Password has been successfully reset. Please sign in with your new password.',
    };
  }

  async getCustomerDashboardData(customerId) {
    if (!customerId) return null;

    const customer = await this.findById(customerId);
    if (!customer) return null;

    const [ordersCol, zonesCol, appsCol, billingsCol] = await Promise.all([
      col('orders'),
      col('dns_zones'),
      col('applications'),
      col('project_billings'),
    ]);

    const [orders, applications] = await Promise.all([
      ordersCol.find({ customer_id: customerId }).sort({ created_at: -1 }).toArray(),
      appsCol.find({ $or: [{ customer_id: customerId }, { client_id: customerId }] }).sort({ created_at: -1 }).toArray(),
    ]);

    const orderDomains = orders.map(o => o.domain).filter(Boolean);
    const appClientIds = applications.map(a => a.client_id).filter(Boolean);

    const [zones, billings] = await Promise.all([
      orderDomains.length ? zonesCol.find({ domain: { $in: orderDomains } }).toArray() : [],
      appClientIds.length ? billingsCol.find({ client_id: { $in: appClientIds } }).toArray() : [],
    ]);

    const zoneMap = new Map(zones.map(z => [z.domain, z]));
    const billingMap = new Map(billings.map(b => [b.client_id, b]));

    const domains = orders.map(o => {
      const z = zoneMap.get(o.domain) || {};
      const ns = Array.isArray(z.nameservers)
        ? z.nameservers
        : (z.nameservers_json ? JSON.parse(z.nameservers_json) : []);
      return {
        orderId: o.order_id,
        domain: o.domain,
        status: o.status,
        dnsStatus: o.dns_status || 'NOT_STARTED',
        dnsApprovalStatus: z.approval_status || 'PENDING',
        zoneStatus: z.status || 'PENDING',
        registeredAt: o.registered_at,
        expiresAt: o.expires_at,
        createdAt: o.created_at,
        nameservers: ns,
        invoiceUrl: `/api/orders/${o.order_id}/invoice`,
      };
    });

    const totalDomains = domains.length;
    const activeDomains = domains.filter(d => (d.status || '').toUpperCase() === 'ACTIVE').length;
    const pendingOrders = orders.filter(o => ['PENDING', 'PROCESSING', 'UNKNOWN'].includes((o.status || '').toUpperCase())).length;
    const totalApplications = applications.length;
    const totalOrders = orders.length;

    const stageNames = {
      1: 'Blueprint & Strategy',
      2: 'Visual Design & Wireframes',
      3: 'Production Development',
      4: 'Content & Integrations',
      5: 'QA & Review',
      6: 'Live Launch',
    };

    const recentActivity = [];
    if (customer.last_login_at) {
      recentActivity.push({
        type: 'AUTH',
        title: 'Customer Sign In',
        timestamp: customer.last_login_at,
        description: 'Signed into WebNavi Customer Portal',
      });
    }
    orders.forEach(o => {
      recentActivity.push({
        type: 'ORDER',
        title: `Domain Order: ${o.domain}`,
        timestamp: o.created_at,
        description: `Order ${o.order_id} • Status: ${o.status || 'PROCESSING'} • ₹${Number(o.total_amount || 0).toFixed(2)}`,
      });
    });
    applications.forEach(a => {
      recentActivity.push({
        type: 'APPLICATION',
        title: `Website Project: ${a.business_name || a.ticket_id}`,
        timestamp: a.created_at,
        description: `Ticket ${a.ticket_id} • Stage ${a.current_stage}: ${stageNames[a.current_stage] || 'In Progress'}`,
      });
    });
    recentActivity.sort((x, y) => new Date(y.timestamp) - new Date(x.timestamp));

    const pendingActions = [];
    if (customer.account_status === 'PENDING_VERIFICATION' || !customer.email_verified_at) {
      pendingActions.push({
        id: 'VERIFY_EMAIL',
        severity: 'HIGH',
        title: 'Verify Your Email Address',
        description: `Please verify ${customer.email} to fully activate all services and access DNS zone controls.`,
        actionType: 'resend_verification',
        actionText: 'Resend Verification Link',
      });
    }
    orders.filter(o => (o.status || '').toUpperCase() === 'PENDING' || (o.payment_status || '').toUpperCase() === 'PENDING').forEach(o => {
      pendingActions.push({
        id: `ORDER_PENDING_${o.order_id}`,
        severity: 'MEDIUM',
        title: `Order Awaiting Confirmation: ${o.domain}`,
        description: `Order ${o.order_id} is pending registrar confirmation.`,
        actionType: 'view_orders',
        actionText: 'View Order Details',
      });
    });

    return {
      customer: {
        id: customer.id,
        fullName: customer.full_name,
        full_name: customer.full_name,
        email: customer.email,
        phone: customer.phone,
        accountStatus: customer.account_status,
        account_status: customer.account_status,
        emailVerified: Boolean(customer.email_verified_at),
        email_verified: Boolean(customer.email_verified_at),
        emailVerifiedAt: customer.email_verified_at,
        email_verified_at: customer.email_verified_at,
        createdAt: customer.created_at,
        created_at: customer.created_at,
        lastLoginAt: customer.last_login_at,
        last_login_at: customer.last_login_at,
      },
      summary: {
        totalDomains,
        activeDomains,
        pendingOrders,
        totalApplications,
        totalOrders,
      },
      metrics: {
        totalDomains,
        activeDomains,
        pendingOrders,
        totalApplications,
        totalOrders,
      },
      pendingActions,
      recentActivity: recentActivity.slice(0, 10),
      domains,
      applications: applications.map(a => {
        const b = billingMap.get(a.client_id);
        return {
          clientId: a.client_id,
          ticketId: a.ticket_id,
          businessName: a.business_name || a.full_name,
          preferredDomain: a.preferred_domain,
          industry: a.industry,
          city: a.city,
          currentStage: a.current_stage,
          stageName: stageNames[a.current_stage] || `Stage ${a.current_stage}`,
          createdAt: a.created_at,
          updatedAt: a.updated_at,
          portalUrl: `/application/${a.client_id}`,
          billingStatus: (b && b.payment_status) ? b.payment_status : 'UNPAID',
        };
      }),
      orders: orders.map(o => ({
        orderId: o.order_id,
        domain: o.domain,
        product: `Domain Registration (${o.domain})`,
        totalAmount: o.total_amount,
        currency: o.currency || 'INR',
        paymentStatus: o.payment_status,
        status: o.status,
        createdAt: o.created_at,
        registeredAt: o.registered_at,
        invoiceUrl: `/api/orders/${o.order_id}/invoice`,
      })),
    };
  }
}

const customerStore = new CustomerStore();
module.exports = customerStore;
module.exports.CustomerStore = CustomerStore;
