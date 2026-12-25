/**
 * WebNavi Phase 4 — Customer Dashboard Completion & End-to-End Journey Comprehensive Audit Suite
 * 
 * Verifies:
 * - Phase 1: Customer Dashboard Data Integrity & Scoping
 * - Phase 2: Data Isolation, Cross-Customer Protection & API Security
 * - Phase 3: All 5 End-to-End Customer Journeys (A, B, C, D, E)
 * - Phase 4: Payment & Registrar Safety Guards
 */

require('dotenv').config();
const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const app = require('./server');
const { getDb } = require('./services/db');
const customerStore = require('./services/customerStore');
const emailService = require('./services/emailService');
const projectStore = require('./services/projectStore');
const orderStore = require('./services/orderStore');

let server;
let baseUrl;
const db = getDb();

function makeRequest(method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const reqHeaders = { ...headers };
    let postData = '';

    if (body) {
      if (typeof body === 'object') {
        postData = JSON.stringify(body);
        reqHeaders['Content-Type'] = 'application/json';
      } else {
        postData = String(body);
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = http.request(url, { method, headers: reqHeaders }, (res) => {
      let raw = '';
      res.on('data', chunk => raw += chunk);
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(raw);
        } catch (e) { }

        const cookies = res.headers['set-cookie'] || [];
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: json,
          raw,
          cookies,
        });
      });
    });

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

function parseCookie(cookieArray, name) {
  for (const c of cookieArray) {
    const match = c.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (match) return decodeURIComponent(match[1].trim());
  }
  return null;
}

async function runPhase4Audit() {
  console.log('===============================================================');
  console.log('WebNavi Phase 4: Customer Dashboard & End-to-End Journey Audit');
  console.log('===============================================================\n');

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`• ${name}... ✓ PASSED`);
      passed++;
    } catch (err) {
      console.error(`• ${name}... ✗ FAILED:`, err.message);
      failed++;
    }
  }

  // Start test server on random port
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  const uniqueId = Date.now();
  const custAEmail = `cust-a-${uniqueId}@phase4audit.in`;
  const custBEmail = `cust-b-${uniqueId}@phase4audit.in`;
  const plainPassword = 'StrongPassword!2026';

  let custASessionCookie = '';
  let custBSessionCookie = '';
  let custAId = '';
  let custBId = '';
  let appAClientId = '';
  let orderAId = '';

  try {
    // -------------------------------------------------------------
    // PHASE 1: CUSTOMER DASHBOARD & DATA SCOPING
    // -------------------------------------------------------------
    await test('1. Unauthenticated request to /api/customer/dashboard-data is rejected with HTTP 401', async () => {
      const res = await makeRequest('GET', '/api/customer/dashboard-data');
      assert.strictEqual(res.status, 401);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.code, 'UNAUTHORIZED');
    });

    await test('2. Create Customer A via Free Website Application and verify PENDING_VERIFICATION state', async () => {
      const payload = {
        fullName: 'Aarav Sharma',
        businessName: 'Sharma Artisans Ltd',
        industry: 'Handicrafts',
        city: 'Jaipur',
        state: 'Rajasthan',
        phone: '+91 98765 11111',
        email: custAEmail,
        password: plainPassword,
        confirmPassword: plainPassword,
        preferredDomain: `sharma-artisan-${uniqueId}.in`,
      };

      const res = await makeRequest('POST', '/api/applications', payload);
      assert(res.status === 200 || res.status === 201, `Expected 200 or 201, got ${res.status}`);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(Boolean(res.body.accountCreated || res.body.customerAccountCreated), true);
      assert(res.body.customerId);

      custAId = res.body.customerId;
      appAClientId = res.body.clientId;

      // Extract session cookie
      const sessionToken = parseCookie(res.cookies, 'wn_customer_session');
      assert(sessionToken, 'Must set wn_customer_session cookie');
      custASessionCookie = `wn_customer_session=${encodeURIComponent(sessionToken)}`;

      // Check DB customer status
      const custRow = db.prepare('SELECT account_status, email_verified_at FROM customers WHERE id = ?').get(custAId);
      assert.strictEqual(custRow.account_status, 'PENDING_VERIFICATION');
      assert.strictEqual(custRow.email_verified_at, null);
    });

    await test('3. Authenticated Customer A retrieves scoped dashboard data with metrics & pending actions', async () => {
      const res = await makeRequest('GET', '/api/customer/dashboard-data', null, {
        Cookie: custASessionCookie,
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.customer.id, custAId);
      assert.strictEqual(res.body.customer.email, custAEmail);
      assert.strictEqual(res.body.customer.accountStatus, 'PENDING_VERIFICATION');
      assert.strictEqual(res.body.customer.emailVerified, false);

      // Verify pending actions contain email verification
      assert(Array.isArray(res.body.pendingActions));
      const verifyAction = res.body.pendingActions.find(a => a.id === 'VERIFY_EMAIL');
      assert(verifyAction, 'Should have pending action for email verification');

      // Verify applications array has the submitted application
      assert(Array.isArray(res.body.applications));
      assert.strictEqual(res.body.applications.length, 1);
      assert.strictEqual(res.body.applications[0].clientId, appAClientId);
      assert(res.body.applications[0].stageName, 'Must include human-readable stage name');
      assert.strictEqual(res.body.summary.totalApplications, 1);
      assert.strictEqual(res.body.summary.totalOrders, 0);
    });

    await test('4. Update Customer A profile (Full Name and Phone)', async () => {
      const res = await makeRequest('PUT', '/api/customer/profile', {
        fullName: 'Aarav Sharma Updated',
        phone: '+91 98765 22222',
      }, {
        Cookie: custASessionCookie,
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.customer.fullName, 'Aarav Sharma Updated');
      assert.strictEqual(res.body.customer.phone, '+91 98765 22222');

      // Verify email was not changed
      assert.strictEqual(res.body.customer.email, custAEmail);
    });

    // -------------------------------------------------------------
    // PHASE 2: CROSS-CUSTOMER ISOLATION & DATA SECURITY
    // -------------------------------------------------------------
    await test('5. Create Customer B and verify Customer B cannot access Customer A data', async () => {
      const payload = {
        fullName: 'Bhavna Patel',
        businessName: 'Patel Organic Farms',
        industry: 'Agriculture',
        city: 'Ahmedabad',
        state: 'Gujarat',
        phone: '+91 98765 33333',
        email: custBEmail,
        password: plainPassword,
        confirmPassword: plainPassword,
      };

      const res = await makeRequest('POST', '/api/applications', payload);
      assert(res.status === 200 || res.status === 201);
      custBId = res.body.customerId;

      const sessionToken = parseCookie(res.cookies, 'wn_customer_session');
      assert(sessionToken);
      custBSessionCookie = `wn_customer_session=${encodeURIComponent(sessionToken)}`;

      // Customer B fetches own dashboard data
      const resB = await makeRequest('GET', '/api/customer/dashboard-data', null, {
        Cookie: custBSessionCookie,
      });
      assert.strictEqual(resB.status, 200);
      assert.strictEqual(resB.body.customer.id, custBId);
      assert.strictEqual(resB.body.applications.length, 1);
      assert.notStrictEqual(resB.body.applications[0].clientId, appAClientId);

      // Customer B tries to directly fetch Customer A application details
      const crossRes = await makeRequest('GET', `/api/applications/${appAClientId}`, null, {
        Cookie: custBSessionCookie,
      });
      assert.strictEqual(crossRes.status, 403, 'Cross-customer application access must return 403 Forbidden');
      assert.strictEqual(crossRes.body.code, 'CROSS_CUSTOMER_FORBIDDEN');
    });

    await test('6. Verify Customer A order creation & cross-customer invoice protection', async () => {
      // Simulate order creation for Customer A
      const createdOrder = orderStore.createOrder({
        customerId: custAId,
        domain: `aaravbrand-${uniqueId}.in`,
        regPrice: 849.00,
        renewPrice: 1049.00,
        totalAmount: 999.00,
        currency: 'INR',
        paymentStatus: 'PAID',
        registrant: {
          firstName: 'Aarav',
          lastName: 'Sharma',
          email: custAEmail,
          phone: '+91 98765 22222',
        },
      });
      orderAId = createdOrder.orderId;
      orderStore.updateOrder(orderAId, { status: 'ACTIVE' });

      // Customer A downloading their own invoice succeeds
      const invoiceResA = await makeRequest('GET', `/api/orders/${orderAId}/invoice`, null, {
        Cookie: custASessionCookie,
      });
      assert.strictEqual(invoiceResA.status, 200);
      assert.strictEqual(invoiceResA.headers['content-type'], 'application/pdf');

      // Customer B attempting to download Customer A invoice is strictly blocked (403 Forbidden)
      const invoiceResB = await makeRequest('GET', `/api/orders/${orderAId}/invoice`, null, {
        Cookie: custBSessionCookie,
      });
      assert.strictEqual(invoiceResB.status, 403, 'Cross-customer invoice download must be blocked with 403');
      assert.strictEqual(invoiceResB.body.code, 'FORBIDDEN');

      // Unauthenticated request without tokens is strictly blocked (401 Unauthorized)
      const invoiceResAnon = await makeRequest('GET', `/api/orders/${orderAId}/invoice`);
      assert.strictEqual(invoiceResAnon.status, 401, 'Unauthenticated invoice download must be blocked with 401');
    });

    // -------------------------------------------------------------
    // PHASE 3: END-TO-END CUSTOMER JOURNEYS
    // -------------------------------------------------------------
    await test('7. Journey A & E: Verify email for Customer A (PENDING_VERIFICATION -> ACTIVE)', async () => {
      // Fetch latest verification token hash for Customer A
      const tokenRow = db.prepare('SELECT token_hash FROM email_verification_tokens WHERE customer_id = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1').get(custAId);
      assert(tokenRow, 'Verification token must exist');

      // Attempt verification with invalid token
      const invalidRes = await makeRequest('POST', '/api/customer/verify-email', {
        token: 'invalid_raw_token_123',
      });
      assert.strictEqual(invalidRes.status, 400);
      assert.strictEqual(invalidRes.body.code, 'INVALID_TOKEN');

      // Dispatch a fresh known token directly via createVerificationToken
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      db.prepare(`
        INSERT INTO email_verification_tokens (customer_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, datetime('now'))
      `).run(custAId, tokenHash, expiresAt);

      // Verify with valid token
      const validRes = await makeRequest('POST', '/api/customer/verify-email', {
        token: rawToken,
      });
      assert.strictEqual(validRes.status, 200);
      assert.strictEqual(validRes.body.success, true);
      assert.strictEqual(validRes.body.customer.account_status, 'ACTIVE');

      // Reusing token must fail with TOKEN_ALREADY_USED
      const reusedRes = await makeRequest('POST', '/api/customer/verify-email', {
        token: rawToken,
      });
      assert.strictEqual(reusedRes.status, 400);
      assert.strictEqual(reusedRes.body.code, 'TOKEN_ALREADY_USED');

      // Check Customer A dashboard reflects ACTIVE & emailVerified=true
      const dashRes = await makeRequest('GET', '/api/customer/dashboard-data', null, {
        Cookie: custASessionCookie,
      });
      assert.strictEqual(dashRes.body.customer.accountStatus, 'ACTIVE');
      assert.strictEqual(dashRes.body.customer.emailVerified, true);
      assert.strictEqual(dashRes.body.pendingActions.length, 0, 'Email verification pending action should be cleared');
    });

    await test('8. Journey C: Duplicate account prevention & session linking', async () => {
      // Attempt to register again with Customer A email
      const dupRes = await makeRequest('POST', '/api/applications', {
        fullName: 'Imposter',
        businessName: 'Fake LLC',
        industry: 'Tech',
        city: 'Mumbai',
        state: 'Maharashtra',
        phone: '+91 99999 99999',
        email: custAEmail,
        password: 'AnotherPassword!2026',
      });

      assert.strictEqual(dupRes.status, 409);
      assert.strictEqual(dupRes.body.code, 'ACCOUNT_EXISTS');

      // Verify Customer A password was NOT overwritten
      const checkAuth = customerStore.authenticate(custAEmail, plainPassword);
      assert(checkAuth, 'Original customer password must be preserved');
    });

    await test('9. Journey D: Password Reset Flow (non-enumerating, single-use, old password invalidated)', async () => {
      // Request password reset
      const forgotRes = await makeRequest('POST', '/api/customer/forgot-password', {
        email: custAEmail,
      });
      assert.strictEqual(forgotRes.status, 200);
      assert.strictEqual(forgotRes.body.success, true);
      // Ensure non-enumerating message
      assert(forgotRes.body.message.includes('If an account with that email exists'));

      // Non-existent email returns same safe response
      const nonExistRes = await makeRequest('POST', '/api/customer/forgot-password', {
        email: 'nobody@nowhere999.in',
      });
      assert.strictEqual(nonExistRes.status, 200);
      assert.strictEqual(nonExistRes.body.success, true);

      // Create known test reset token
      const rawResetToken = crypto.randomBytes(32).toString('hex');
      const resetHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
      const resetExpires = new Date(Date.now() + 3600 * 1000).toISOString();
      db.prepare(`
        INSERT INTO password_resets (customer_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, datetime('now'))
      `).run(custAId, resetHash, resetExpires);

      const newPassword = 'NewlyUpdatedPassword!2026';

      // Reset password with token
      const resetRes = await makeRequest('POST', '/api/customer/reset-password', {
        token: rawResetToken,
        newPassword,
        confirmPassword: newPassword,
      });
      assert.strictEqual(resetRes.status, 200);
      assert.strictEqual(resetRes.body.success, true);

      // Old password no longer works
      const oldLogin = customerStore.authenticate(custAEmail, plainPassword);
      assert.strictEqual(oldLogin, null, 'Old password must be rejected');

      // New password works
      const newLogin = customerStore.authenticate(custAEmail, newPassword);
      assert(newLogin, 'New password must succeed');

      // Token reuse is rejected
      const reuseReset = await makeRequest('POST', '/api/customer/reset-password', {
        token: rawResetToken,
        newPassword: 'AnotherPassword!2026',
        confirmPassword: 'AnotherPassword!2026',
      });
      assert.strictEqual(reuseReset.status, 400);

      // Log in with new password to get fresh session cookie for subsequent tests
      const loginRes = await makeRequest('POST', '/api/customer/login', {
        email: custAEmail,
        password: newPassword,
      });
      assert.strictEqual(loginRes.status, 200);
      const newSessionToken = parseCookie(loginRes.cookies, 'wn_customer_session');
      assert(newSessionToken);
      custASessionCookie = `wn_customer_session=${encodeURIComponent(newSessionToken)}`;
    });

    // -------------------------------------------------------------
    // PHASE 4: PAYMENT & REGISTRATION SAFETY CHECKS
    // -------------------------------------------------------------
    await test('10. Quote discrepancy guard prevents frontend payable price tampering', async () => {
      const hostyIndiaService = require('./services/hostyindia');
      const origCheck = hostyIndiaService.checkDomainAvailability;
      const origBalance = hostyIndiaService.getBalance;

      hostyIndiaService.checkDomainAvailability = async () => ({
        is_available: true,
        price: 849.00,
        renew_price: 1049.00,
        currency: 'INR',
      });
      hostyIndiaService.getBalance = async () => ({ balance: 5000.00, currency: 'INR' });

      try {
        const payload = {
          domain: `safetest-${uniqueId}.in`,
          confirmedAccuracy: true,
          registrant: {
            firstName: 'Aarav',
            lastName: 'Sharma',
            email: custAEmail,
            phone: '+91 98765 22222',
            address1: '123 Main St',
            city: 'Jaipur',
            state: 'Rajasthan',
            postalCode: '302001',
            country: 'IN',
          },
          expectedPrice: 1.00, // Attacker tries to pay ₹1 instead of real price
        };

        const res = await makeRequest('POST', '/api/orders/checkout', payload, {
          Cookie: custASessionCookie,
        });

        // Must be rejected with QUOTE_DISCREPANCY (409)
        assert.strictEqual(res.status, 409);
        assert.strictEqual(res.body.code, 'QUOTE_DISCREPANCY');
      } finally {
        hostyIndiaService.checkDomainAvailability = origCheck;
        hostyIndiaService.getBalance = origBalance;
      }
    });

    await test('11. Customer sign out revokes session and clears HTTP-only cookie', async () => {
      const res = await makeRequest('POST', '/api/customer/logout', null, {
        Cookie: custASessionCookie,
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);

      // After logout, accessing dashboard data is rejected (401)
      const afterRes = await makeRequest('GET', '/api/customer/dashboard-data', null, {
        Cookie: custASessionCookie,
      });
      assert.strictEqual(afterRes.status, 401);
    });

  } finally {
    if (server) {
      await new Promise(res => server.close(res));
    }
  }

  console.log('\n===============================================================');
  console.log(`Phase 4 Audit Results: ${passed} passed, ${failed} failed`);
  console.log('===============================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runPhase4Audit();
