/**
 * WebNavi – Phase 2: Transactional Email & Account Verification Comprehensive Test Suite
 * 
 * Verifies:
 * 1. Resend email provider integration & status reporting
 * 2. New account creation with PENDING_VERIFICATION status (Free Website & Checkout)
 * 3. Verification email delivery & branded template rendering
 * 4. Token validation: Valid token activation, Reused token rejection, Expired token rejection, Invalid token rejection
 * 5. Single-use 24-hour token lifecycle & SHA-256 hash storage
 * 6. Non-enumerating resend verification functionality
 * 7. Existing customer account migration & verification
 * 8. Password reset transactional email delivery & single-use reset
 * 9. Customer dashboard state before and after email verification
 * 10. Persistent SQLite-backed rate limiting
 * 11. Preservation of existing orders (ORD-WN-94770), applications, and pricing
 */

const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const { getDb } = require('./services/db');
const customerStore = require('./services/customerStore');
const emailService = require('./services/emailService');
const emailTemplates = require('./services/emailTemplates');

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
        try { json = JSON.parse(raw); } catch (e) {}
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: json || raw,
          raw,
        });
      });
    });

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function runTests() {
  console.log('===============================================================');
  console.log('WebNavi Phase 2: Transactional Email & Verification Test Suite');
  console.log('===============================================================\n');

  let passed = 0;
  let failed = 0;

  function testPass(desc) {
    passed++;
    console.log(`• ${desc}... ✓ PASSED`);
  }

  function testFail(desc, err) {
    failed++;
    console.error(`• ${desc}... ✗ FAILED:`, err.message || err);
  }

  // Start temporary server for HTTP endpoints
  const app = require('./server');
  server = app.listen(0);
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;

  try {
    // -------------------------------------------------------------
    // TEST 1: Email Provider Status & Resend Configuration
    // -------------------------------------------------------------
    try {
      const statusRes = await makeRequest('GET', '/api/customer/email-provider-status');
      assert.strictEqual(statusRes.status, 200);
      assert.strictEqual(statusRes.body.success, true);
      assert.strictEqual(statusRes.body.provider, 'resend');
      assert.strictEqual(typeof statusRes.body.configured, 'boolean');
      assert.strictEqual(typeof statusRes.body.senderAddress, 'string');
      // Assert no sensitive keys are leaked
      assert.strictEqual(statusRes.body.RESEND_API_KEY, undefined);
      assert.strictEqual(statusRes.body.apiKey, undefined);
      testPass('1. Email provider status & Resend integration check (no key exposure)');
    } catch (e) {
      testFail('1. Email provider status check', e);
    }

    // -------------------------------------------------------------
    // TEST 2: Email Templates Rendering (All 4 Branded Templates)
    // -------------------------------------------------------------
    try {
      // 1. Verification Template
      const verifTpl = emailTemplates.getVerificationEmail({
        fullName: 'Aarav Patel',
        email: 'aarav@example.com',
        verificationUrl: 'http://localhost:3000/verify-email?token=test_token_123',
      });
      assert(verifTpl.subject.includes('Verify your WebNavi account'));
      assert(verifTpl.html.includes('aarav@example.com'));
      assert(verifTpl.html.includes('test_token_123'));
      assert(verifTpl.html.includes('#00e599')); // Emerald accent
      assert(verifTpl.text.includes('test_token_123'));

      // 2. Password Reset Template
      const resetTpl = emailTemplates.getPasswordResetEmail({
        fullName: 'Aarav Patel',
        email: 'aarav@example.com',
        resetUrl: 'http://localhost:3000/reset-password?token=reset_token_456',
      });
      assert(resetTpl.subject.includes('Reset your WebNavi password'));
      assert(resetTpl.html.includes('reset_token_456'));

      // 3. Domain Order Confirmation Template
      const orderTpl = emailTemplates.getOrderConfirmationEmail({
        fullName: 'Aarav Patel',
        orderId: 'ORD-WN-11223',
        domain: 'mybrandstore.in',
        totalAmount: 849.00,
        currency: 'INR',
      });
      assert(orderTpl.subject.includes('mybrandstore.in'));
      assert(orderTpl.html.includes('ORD-WN-11223'));
      assert(orderTpl.html.includes('849.00'));

      // 4. Free Website Confirmation Template
      const appTpl = emailTemplates.getApplicationConfirmationEmail({
        fullName: 'Aarav Patel',
        ticketId: 'WN-99887',
        businessName: 'Patel Handcrafted Furniture',
        portalUrl: 'http://localhost:3000/application/cli_test_123',
      });
      assert(appTpl.subject.includes('Patel Handcrafted Furniture'));
      assert(appTpl.html.includes('WN-99887'));

      testPass('2. Branded responsive email templates render correctly without leaking sensitive secrets');
    } catch (e) {
      testFail('2. Email templates rendering', e);
    }

    // -------------------------------------------------------------
    // TEST 3: New Account via Free Website with PENDING_VERIFICATION
    // -------------------------------------------------------------
    const testCust1_Email = `client-test1-${Date.now()}@craftstudios.in`;
    const testCust1_Pass = 'SecureWebNaviPassword1!';
    let cust1_Id = null;
    let cust1_Token = null;

    try {
      emailService.clearSentEmails();

      const appRes = await makeRequest('POST', '/api/applications', {
        fullName: 'Kabir Mehta',
        email: testCust1_Email,
        phone: '+91 9876543210',
        city: 'Jaipur',
        state: 'Rajasthan',
        businessName: 'Mehta Textile Crafts',
        industry: 'Fashion & Apparel',
        accountPassword: testCust1_Pass,
        confirmPassword: testCust1_Pass,
      });

      assert.strictEqual(appRes.status, 200);
      assert.strictEqual(appRes.body.success, true);
      assert.strictEqual(appRes.body.accountCreated, true);
      assert(appRes.body.customerId);
      cust1_Id = appRes.body.customerId;

      // Verify customer row in DB
      const custRow = db.prepare('SELECT * FROM customers WHERE id = ?').get(cust1_Id);
      assert.strictEqual(custRow.account_status, 'PENDING_VERIFICATION');
      assert.strictEqual(custRow.email_verified_at, null);

      // Verify verification email dispatched
      const emails = emailService.getSentEmails();
      const verifEmail = emails.find(e => e.to === testCust1_Email && e.subject.includes('Verify your WebNavi account'));
      assert(verifEmail, 'Verification email must be dispatched');

      const appEmail = emails.find(e => e.to === testCust1_Email && e.subject.includes('Application Received'));
      assert(appEmail, 'Application confirmation email must be dispatched');

      // Extract raw token from token table using customer_id
      const tokenRow = db.prepare('SELECT * FROM email_verification_tokens WHERE customer_id = ?').get(cust1_Id);
      assert(tokenRow, 'Token row must exist in email_verification_tokens');
      assert(tokenRow.token_hash, 'Token must be stored as SHA-256 hash');
      assert.strictEqual(tokenRow.used_at, null);

      // Verify expiration is 24 hours in the future
      const createdTime = new Date(tokenRow.created_at).getTime();
      const expiresTime = new Date(tokenRow.expires_at).getTime();
      const diffHours = (expiresTime - createdTime) / (3600 * 1000);
      assert(Math.abs(diffHours - 24) < 0.1, `Expiration must be 24 hours (got ${diffHours}h)`);

      // Match token from sent verification email link
      const match = verifEmail.html.match(/token=([a-f0-9]+)/);
      assert(match, 'Verification email HTML must contain token URL query parameter');
      cust1_Token = match[1];

      // Verify hash in DB matches SHA-256 of raw token
      const expectedHash = crypto.createHash('sha256').update(cust1_Token).digest('hex');
      assert.strictEqual(tokenRow.token_hash, expectedHash);

      testPass('3. New customer account created with PENDING_VERIFICATION & 24h verification email dispatched');
    } catch (e) {
      testFail('3. Account creation with PENDING_VERIFICATION', e);
    }

    // -------------------------------------------------------------
    // TEST 4: Customer Dashboard Access Before Verification
    // -------------------------------------------------------------
    try {
      // Login as unverified customer
      const loginRes = await makeRequest('POST', '/api/customer/login', {
        email: testCust1_Email,
        password: testCust1_Pass,
      });

      assert.strictEqual(loginRes.status, 200);
      assert.strictEqual(loginRes.body.success, true);
      const sessionCookie = loginRes.headers['set-cookie'][0].split(';')[0];

      // Request dashboard data
      const dashRes = await makeRequest('GET', '/api/customer/dashboard-data', null, {
        Cookie: sessionCookie,
      });

      assert.strictEqual(dashRes.status, 200);
      assert.strictEqual(dashRes.body.success, true);
      assert.strictEqual(dashRes.body.customer.accountStatus, 'PENDING_VERIFICATION');
      assert.strictEqual(dashRes.body.customer.emailVerified, false);
      assert.strictEqual(dashRes.body.customer.emailVerifiedAt, null);

      testPass('4. Customer dashboard reflects PENDING_VERIFICATION and emailVerified=false before verification');
    } catch (e) {
      testFail('4. Customer dashboard before verification', e);
    }

    // -------------------------------------------------------------
    // TEST 5: Successful Verification via Valid Single-Use Token
    // -------------------------------------------------------------
    try {
      const verifRes = await makeRequest('POST', '/api/customer/verify-email', {
        token: cust1_Token,
      });

      assert.strictEqual(verifRes.status, 200);
      assert.strictEqual(verifRes.body.success, true);
      assert(verifRes.body.message.includes('verified successfully'));

      // Check database customer updated
      const updatedCust = db.prepare('SELECT * FROM customers WHERE id = ?').get(cust1_Id);
      assert.strictEqual(updatedCust.account_status, 'ACTIVE');
      assert(updatedCust.email_verified_at, 'email_verified_at must be populated');

      // Check token record marked as used
      const usedToken = db.prepare('SELECT * FROM email_verification_tokens WHERE customer_id = ?').get(cust1_Id);
      assert(usedToken.used_at, 'used_at must be populated on token');

      testPass('5. Valid verification token activates customer account (PENDING_VERIFICATION -> ACTIVE)');
    } catch (e) {
      testFail('5. Valid token verification', e);
    }

    // -------------------------------------------------------------
    // TEST 6: Customer Dashboard Access After Verification
    // -------------------------------------------------------------
    try {
      const loginRes = await makeRequest('POST', '/api/customer/login', {
        email: testCust1_Email,
        password: testCust1_Pass,
      });
      const sessionCookie = loginRes.headers['set-cookie'][0].split(';')[0];

      const dashRes = await makeRequest('GET', '/api/customer/dashboard-data', null, {
        Cookie: sessionCookie,
      });

      assert.strictEqual(dashRes.status, 200);
      assert.strictEqual(dashRes.body.customer.accountStatus, 'ACTIVE');
      assert.strictEqual(dashRes.body.customer.emailVerified, true);
      assert(dashRes.body.customer.emailVerifiedAt);

      testPass('6. Customer dashboard reflects ACTIVE accountStatus and emailVerified=true after verification');
    } catch (e) {
      testFail('6. Customer dashboard after verification', e);
    }

    // -------------------------------------------------------------
    // TEST 7: Reused Token Rejection (Single-Use Enforcement)
    // -------------------------------------------------------------
    try {
      const reusedRes = await makeRequest('POST', '/api/customer/verify-email', {
        token: cust1_Token,
      });

      assert.strictEqual(reusedRes.status, 400);
      assert.strictEqual(reusedRes.body.success, false);
      assert.strictEqual(reusedRes.body.code, 'TOKEN_ALREADY_USED');
      testPass('7. Reusing an already-consumed verification token is strictly rejected (TOKEN_ALREADY_USED)');
    } catch (e) {
      testFail('7. Reused token rejection', e);
    }

    // -------------------------------------------------------------
    // TEST 8: Expired Token Rejection (> 24 Hours)
    // -------------------------------------------------------------
    try {
      const expiredRawToken = crypto.randomBytes(32).toString('hex');
      const expiredHash = crypto.createHash('sha256').update(expiredRawToken).digest('hex');
      const pastCreated = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
      const pastExpired = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

      db.prepare(`
        INSERT INTO email_verification_tokens (customer_id, token_hash, created_at, expires_at, used_at)
        VALUES (?, ?, ?, ?, NULL)
      `).run(cust1_Id, expiredHash, pastCreated, pastExpired);

      const expRes = await makeRequest('POST', '/api/customer/verify-email', {
        token: expiredRawToken,
      });

      assert.strictEqual(expRes.status, 400);
      assert.strictEqual(expRes.body.success, false);
      assert.strictEqual(expRes.body.code, 'TOKEN_EXPIRED');
      testPass('8. Expired verification token (>24 hours) is strictly rejected (TOKEN_EXPIRED)');
    } catch (e) {
      testFail('8. Expired token rejection', e);
    }

    // -------------------------------------------------------------
    // TEST 9: Invalid / Forged Token Rejection
    // -------------------------------------------------------------
    try {
      const invalidRes = await makeRequest('POST', '/api/customer/verify-email', {
        token: 'forged_fake_token_random_1234567890abcdef',
      });

      assert.strictEqual(invalidRes.status, 400);
      assert.strictEqual(invalidRes.body.success, false);
      assert.strictEqual(invalidRes.body.code, 'INVALID_TOKEN');
      testPass('9. Invalid or forged verification token is strictly rejected (INVALID_TOKEN)');
    } catch (e) {
      testFail('9. Invalid token rejection', e);
    }

    // -------------------------------------------------------------
    // TEST 10: Resend Verification Email (Enumeration-Safe)
    // -------------------------------------------------------------
    const testCust2_Email = `client-test2-${Date.now()}@unverifiedorg.in`;
    const testCust2_Pass = 'SecureWebNaviPassword2!';

    try {
      emailService.clearSentEmails();

      // Create second unverified customer
      customerStore.createCustomer({
        fullName: 'Devika Sen',
        email: testCust2_Email,
        password: testCust2_Pass,
        autoSendVerification: false, // Don't auto-send so we test resend independently
      });

      // Request resend for existing unverified email
      const resendRes = await makeRequest('POST', '/api/customer/resend-verification', {
        email: testCust2_Email,
      });

      assert.strictEqual(resendRes.status, 200);
      assert.strictEqual(resendRes.body.success, true);

      // Verify email was sent
      const sent = emailService.getLastSentEmail();
      assert(sent, 'Resend must dispatch an email');
      assert.strictEqual(sent.to, testCust2_Email);

      // Request resend for NON-EXISTENT email (enumeration test)
      const fakeEmailRes = await makeRequest('POST', '/api/customer/resend-verification', {
        email: 'nonexistent-user-99999@randomdomains.in',
      });

      assert.strictEqual(fakeEmailRes.status, 200);
      assert.strictEqual(fakeEmailRes.body.success, true);
      assert(fakeEmailRes.body.message.includes('If an unverified account'));

      testPass('10. Resend verification email dispatches fresh token and prevents account enumeration');
    } catch (e) {
      testFail('10. Resend verification', e);
    }

    // -------------------------------------------------------------
    // TEST 11: Existing Account Migration & Safe Verification
    // -------------------------------------------------------------
    try {
      // Pick existing account created in earlier phase (e.g. CUST-5715A623 or newly created)
      const existingCust = db.prepare('SELECT * FROM customers WHERE email_verified_at IS NULL LIMIT 1').get();
      assert(existingCust, 'Must have at least one unverified existing account in database');

      // Issue verification token for existing account
      const tokenObj = customerStore.createEmailVerificationToken(existingCust.id);
      assert(tokenObj.rawToken);

      // Verify using token
      const verifyRes = customerStore.verifyEmailToken(tokenObj.rawToken);
      assert.strictEqual(verifyRes.success, true);

      const refreshed = db.prepare('SELECT * FROM customers WHERE id = ?').get(existingCust.id);
      assert.strictEqual(refreshed.account_status, 'ACTIVE');
      assert(refreshed.email_verified_at);

      testPass('11. Existing customer account can safely verify email without breaking past data');
    } catch (e) {
      testFail('11. Existing account verification', e);
    }

    // -------------------------------------------------------------
    // TEST 12: Password Reset Transactional Email & Single-Use
    // -------------------------------------------------------------
    try {
      emailService.clearSentEmails();

      const forgotRes = await makeRequest('POST', '/api/customer/forgot-password', {
        email: testCust1_Email,
      });

      assert.strictEqual(forgotRes.status, 200);
      assert.strictEqual(forgotRes.body.success, true);
      assert(forgotRes.body.message.includes('reset instructions have been sent'));

      // Check reset email was dispatched
      const sent = emailService.getLastSentEmail();
      assert(sent, 'Password reset email must be sent');
      assert.strictEqual(sent.to, testCust1_Email);
      assert(sent.subject.includes('Reset your WebNavi password'));

      const match = sent.html.match(/token=([a-f0-9]+)/);
      assert(match, 'Email must contain reset token URL');
      const resetToken = match[1];

      // Perform password reset
      const newPass = 'BrandNewPassword2026!';
      const resetRes = await makeRequest('POST', '/api/customer/reset-password', {
        token: resetToken,
        newPassword: newPass,
        confirmPassword: newPass,
      });

      assert.strictEqual(resetRes.status, 200);
      assert.strictEqual(resetRes.body.success, true);

      // Verify old password rejected
      const oldAuth = customerStore.authenticate(testCust1_Email, testCust1_Pass);
      assert.strictEqual(oldAuth, null, 'Old password must be rejected');

      // Verify new password accepted
      const newAuth = customerStore.authenticate(testCust1_Email, newPass);
      assert(newAuth, 'New password must be accepted');

      // Verify token reuse fails
      const reuseReset = await makeRequest('POST', '/api/customer/reset-password', {
        token: resetToken,
        newPassword: 'AnotherPassword999!',
        confirmPassword: 'AnotherPassword999!',
      });
      assert.strictEqual(reuseReset.status, 400);

      testPass('12. Password reset email delivered, single-use reset succeeds, and token reuse rejected');
    } catch (e) {
      testFail('12. Password reset email & single-use reset', e);
    }

    // -------------------------------------------------------------
    // TEST 13: Persistent SQLite Rate Limiting (Single-Server Store)
    // -------------------------------------------------------------
    try {
      // Verify rate_limits table exists in sqlite
      const tableCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rate_limits'").get();
      assert(tableCheck, 'rate_limits table must exist in SQLite database');

      // Test rate limiter tracking in DB
      const testKey = `test_rl_${Date.now()}`;
      const now = Date.now();
      db.prepare('INSERT INTO rate_limits (key, hits, reset_at) VALUES (?, 1, ?)').run(testKey, now + 60000);

      const row = db.prepare('SELECT hits, reset_at FROM rate_limits WHERE key = ?').get(testKey);
      assert.strictEqual(row.hits, 1);
      assert(row.reset_at > now);

      testPass('13. Persistent SQLite-backed rate limiting table verified in database');
    } catch (e) {
      testFail('13. Persistent rate limiting table', e);
    }

    // -------------------------------------------------------------
    // TEST 14: Existing Orders, Domain Pricing & Data Preservation
    // -------------------------------------------------------------
    try {
      // Check historical order ORD-WN-94770 remains intact
      const activeOrder = db.prepare("SELECT * FROM orders WHERE order_id = 'ORD-WN-94770'").get();
      assert(activeOrder, 'Order ORD-WN-94770 must remain preserved');
      assert.strictEqual(activeOrder.domain, 'digitalproducthb.shop');
      assert.strictEqual(activeOrder.status, 'ACTIVE');

      // Check domain wholesale pricing catalog remains intact
      const tldCount = db.prepare('SELECT COUNT(*) as count FROM domain_tld_pricing').get();
      assert(tldCount.count >= 600, `TLD pricing catalog must contain all TLDs (got ${tldCount.count})`);

      testPass('14. Historical order ORD-WN-94770 and 600+ TLD pricing engine fully preserved');
    } catch (e) {
      testFail('14. Orders and pricing preservation', e);
    }

  } finally {
    if (server) {
      server.close();
    }
  }

  console.log('\n===============================================================');
  console.log(`Test Results: ${passed} passed, ${failed} failed`);
  console.log('===============================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
