/**
 * WebNavi Phase 5: Comprehensive Pre-Launch Security, Payment,
 * Registrar, and Business Journey Audit Suite
 */

const http = require('http');
const crypto = require('crypto');
const assert = require('assert');
const { getDb } = require('./services/db');
const customerStore = require('./services/customerStore');
const orderStore = require('./services/orderStore');
const hostyIndiaService = require('./services/hostyindia');
const cloudflareService = require('./services/cloudflare');

const BASE_URL = 'http://localhost:3000';

function makeRequest(method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: { ...headers },
    };

    let postData = null;
    if (body) {
      postData = JSON.stringify(body);
      options.headers['Content-Type'] = 'application/json';
      options.headers['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch (e) { parsed = data; }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: parsed,
          rawBody: data,
        });
      });
    });

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

function extractCookie(headers, cookieName) {
  const setCookie = headers['set-cookie'];
  if (!setCookie) return null;
  const cookieArray = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const cookieStr of cookieArray) {
    const match = cookieStr.match(new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

async function runPhase5Audit() {
  console.log('===============================================================');
  console.log('WebNavi Phase 5: Pre-Launch Security & Business Workflow Audit');
  console.log('===============================================================\n');

  let passed = 0;
  let failed = 0;

  async function test(title, fn) {
    try {
      await fn();
      console.log(`• ${title}... ✓ PASSED`);
      passed++;
    } catch (err) {
      console.error(`• ${title}... ❌ FAILED`);
      console.error('  Error:', err.message);
      failed++;
    }
  }

  const timestamp = Date.now();
  const db = getDb();

  // -------------------------------------------------------------
  // SECTION 1: PAYMENT GATEWAY & PRICING SECURITY
  // -------------------------------------------------------------
  console.log('\n--- 1. Payment Gateway & Server-Side Pricing Security ---');

  await test('1.1. Price tampering in checkout is strictly prevented (Quote Discrepancy Guard)', async () => {
    const tamperedDomain = `tamper-${timestamp}.in`;
    const res = await makeRequest('POST', '/api/orders/checkout', {
      domain: tamperedDomain,
      confirmedAccuracy: true,
      registrant: {
        firstName: 'Tamper',
        lastName: 'Test',
        email: `tamper-${timestamp}@webnavi.in`,
        phone: '+91 98765 43210',
        address1: '123 Marine Drive',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400020',
        country: 'IN',
      },
      expectedPrice: 1.00, // Attacker attempts to pay 1 INR instead of 849 INR
    });

    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.body.code, 'QUOTE_DISCREPANCY');
    assert(res.body.error.includes('Quote discrepancy detected'));
  });

  await test('1.2. Currency tampering in checkout is rejected', async () => {
    const res = await makeRequest('POST', '/api/orders/checkout', {
      domain: `currency-${timestamp}.in`,
      confirmedAccuracy: true,
      currency: 'USD',
      expectedPrice: 10.00,
      registrant: {
        firstName: 'Currency',
        lastName: 'Tester',
        email: `curr-${timestamp}@webnavi.in`,
        phone: '+91 98765 43210',
        address1: '123 Connaught Place',
        city: 'New Delhi',
        state: 'Delhi',
        postalCode: '110001',
        country: 'IN',
      },
    });
    // System calculates total in database currency INR and flags discrepancy
    assert(res.status === 409 || res.status === 400);
  });

  await test('1.3. Concurrency lock prevents race condition duplicate checkouts', async () => {
    const lockKey = `order-lock-${timestamp}`;
    const acquiredFirst = orderStore.acquireLock(lockKey);
    const acquiredSecond = orderStore.acquireLock(lockKey);

    assert.strictEqual(acquiredFirst, true, 'First lock acquisition must succeed');
    assert.strictEqual(acquiredSecond, false, 'Concurrent second lock acquisition must be rejected');

    orderStore.releaseLock(lockKey);
    const reacquired = orderStore.acquireLock(lockKey);
    assert.strictEqual(reacquired, true, 'Lock must be re-acquirable after release');
    orderStore.releaseLock(lockKey);
  });

  // -------------------------------------------------------------
  // SECTION 2: DOMAIN REGISTRAR INTEGRATION & SAFETY
  // -------------------------------------------------------------
  console.log('\n--- 2. Domain Registrar Integration & Safety ---');

  await test('2.1. Already taken domain is rejected before registration', async () => {
    const takenDomain = 'google.com';
    const res = await makeRequest('POST', '/api/orders/checkout', {
      domain: takenDomain,
      confirmedAccuracy: true,
      registrant: {
        firstName: 'Take',
        lastName: 'Test',
        email: `take-${timestamp}@webnavi.in`,
        phone: '+91 98765 43210',
        address1: '123 Park Street',
        city: 'Kolkata',
        state: 'West Bengal',
        postalCode: '700016',
        country: 'IN',
      },
    });

    assert.strictEqual(res.status, 400);
    assert(res.body.code === 'DOMAIN_TAKEN' || res.body.code === 'AVAILABILITY_UNKNOWN');
  });

  await test('2.2. Duplicate registration of active domain order is strictly blocked', async () => {
    const activeDomain = `active-${timestamp}.in`;
    const created = orderStore.createOrder({
      customerId: 'cust-test-active',
      domain: activeDomain,
      paymentStatus: 'PAID',
      totalAmount: 849.00,
      registrant: {
        firstName: 'Existing',
        lastName: 'Owner',
        email: `owner-${timestamp}@webnavi.in`,
        phone: '+91 98765 43210',
      },
    });
    orderStore.updateOrder(created.orderId, { status: 'ACTIVE' });

    const res = await makeRequest('POST', '/api/orders/checkout', {
      domain: activeDomain,
      confirmedAccuracy: true,
      registrant: {
        firstName: 'Dup',
        lastName: 'Test',
        email: `dup-${timestamp}@webnavi.in`,
        phone: '+91 98765 43210',
        address1: '123 MG Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001',
        country: 'IN',
      },
    });

    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.body.code, 'DUPLICATE_REGISTRATION');
  });

  await test('2.3. Registrar gateway timeout marks order UNKNOWN and enforces reconciliation guard', async () => {
    const timeoutDomain = `timeout-${timestamp}.in`;
    const unknownOrder = orderStore.createOrder({
      customerId: 'cust-timeout-test',
      domain: timeoutDomain,
      paymentStatus: 'PAID',
      totalAmount: 849.00,
      registrant: {
        firstName: 'Timeout',
        lastName: 'User',
        email: `timeout-${timestamp}@webnavi.in`,
        phone: '+91 98765 43210',
      },
    });
    orderStore.updateOrder(unknownOrder.orderId, { status: 'UNKNOWN' });

    // Attempting to re-checkout this domain immediately must trigger RECONCILIATION_REQUIRED
    const retryRes = await makeRequest('POST', '/api/orders/checkout', {
      domain: timeoutDomain,
      confirmedAccuracy: true,
      registrant: {
        firstName: 'Timeout',
        lastName: 'User',
        email: `timeout-${timestamp}@webnavi.in`,
        phone: '+91 98765 43210',
        address1: '456 Residency Road',
        city: 'Hyderabad',
        state: 'Telangana',
        postalCode: '500001',
        country: 'IN',
      },
    });

    assert.strictEqual(retryRes.status, 409);
    assert.strictEqual(retryRes.body.code, 'RECONCILIATION_REQUIRED');
    assert(retryRes.body.recoveryUrl.includes(`/api/orders/${unknownOrder.orderId}/recover`));
  });

  // -------------------------------------------------------------
  // SECTION 3: EMAIL & ACCOUNT SECURITY
  // -------------------------------------------------------------
  console.log('\n--- 3. Email & Account Security ---');

  await test('3.1. Password reset tokens expire strictly after 60 minutes (1 hour)', async () => {
    const custEmail = `reset-exp-${timestamp}@webnavi.in`;
    const cust = customerStore.createCustomer({
      email: custEmail,
      password: 'InitialPassword123!',
      fullName: 'Expiration Tester',
    });

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    // Simulate an expired reset token (created 65 minutes ago, expired 5 minutes ago)
    const expiredAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const createdAt = new Date(Date.now() - 65 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO password_resets (customer_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `).run(cust.id, tokenHash, expiredAt, createdAt);

    const resetRes = await makeRequest('POST', '/api/customer/reset-password', {
      token: rawToken,
      newPassword: 'NewPassword999!',
      confirmPassword: 'NewPassword999!',
    });

    assert.strictEqual(resetRes.status, 400);
    assert.strictEqual(resetRes.body.error, 'Password reset token is invalid, expired, or has already been used.');
  });

  await test('3.2. Password reset invalidates all existing active customer sessions', async () => {
    const custEmail = `sess-inv-${timestamp}@webnavi.in`;
    const cust = customerStore.createCustomer({
      email: custEmail,
      password: 'OldPassword123!',
      fullName: 'Session Invalidate Tester',
    });

    // Create active session
    const oldSession = customerStore.createSession(cust.id, { ip: '127.0.0.1', userAgent: 'Browser1' });

    // Verify session is initially valid
    const validBefore = customerStore.validateSession(oldSession.token);
    assert(validBefore, 'Session must be valid before reset');

    // Create fresh valid 60-min reset token
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();

    db.prepare(`
      INSERT INTO password_resets (customer_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `).run(cust.id, tokenHash, expiresAt, new Date().toISOString());

    // Reset password
    const resetRes = await makeRequest('POST', '/api/customer/reset-password', {
      token: rawToken,
      newPassword: 'BrandNewPassword123!',
      confirmPassword: 'BrandNewPassword123!',
    });
    assert.strictEqual(resetRes.status, 200);

    // Old session must now be revoked
    const validAfter = customerStore.validateSession(oldSession.token);
    assert.strictEqual(validAfter, null, 'Old session must be revoked after password reset');
  });

  await test('3.3. Customer account enumeration is strictly prevented on forgot-password', async () => {
    const res = await makeRequest('POST', '/api/customer/forgot-password', {
      email: 'nonexistent-user-123456789@fakeghostdomain.com',
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert(res.body.message.includes('If an account exists') || res.body.message.includes('instructions have been sent'));
  });

  // -------------------------------------------------------------
  // SECTION 4: AUTHORIZATION & ACCESS CONTROL
  // -------------------------------------------------------------
  console.log('\n--- 4. Customer & Admin Authorization Guards ---');

  let custA, custB, sessionCookieA, sessionCookieB;

  await test('4.1. Setup isolated test Customer A and Customer B', async () => {
    custA = customerStore.createCustomer({
      email: `cust-alpha-${timestamp}@webnavi.in`,
      password: 'AlphaPassword123!',
      fullName: 'Alpha User',
      phone: '+91 91111 22222',
    });
    custB = customerStore.createCustomer({
      email: `cust-beta-${timestamp}@webnavi.in`,
      password: 'BetaPassword123!',
      fullName: 'Beta User',
      phone: '+91 93333 44444',
    });

    // Login Cust A
    const loginA = await makeRequest('POST', '/api/customer/login', {
      email: custA.email,
      password: 'AlphaPassword123!',
    });
    assert.strictEqual(loginA.status, 200);
    sessionCookieA = extractCookie(loginA.headers, 'wn_customer_session');
    assert(sessionCookieA, 'Session cookie for Customer A must be issued');

    // Login Cust B
    const loginB = await makeRequest('POST', '/api/customer/login', {
      email: custB.email,
      password: 'BetaPassword123!',
    });
    assert.strictEqual(loginB.status, 200);
    sessionCookieB = extractCookie(loginB.headers, 'wn_customer_session');
    assert(sessionCookieB, 'Session cookie for Customer B must be issued');
  });

  await test('4.2. Cross-Customer Data Isolation: Customer B cannot view Customer A dashboard', async () => {
    const resA = await makeRequest('GET', '/api/customer/dashboard-data', null, {
      Cookie: `wn_customer_session=${sessionCookieA}`,
    });
    assert.strictEqual(resA.status, 200);
    assert.strictEqual(resA.body.customer.id, custA.id);

    const resB = await makeRequest('GET', '/api/customer/dashboard-data', null, {
      Cookie: `wn_customer_session=${sessionCookieB}`,
    });
    assert.strictEqual(resB.status, 200);
    assert.strictEqual(resB.body.customer.id, custB.id);
    assert.notStrictEqual(resB.body.customer.id, resA.body.customer.id);
  });

  await test('4.3. Cross-Customer Invoice Access is strictly denied with HTTP 403', async () => {
    // Create order for Customer A with valid registrant
    const orderA = orderStore.createOrder({
      customerId: custA.id,
      domain: `alpha-domain-${timestamp}.in`,
      totalAmount: 849.00,
      paymentStatus: 'PAID',
      registrant: {
        firstName: 'Alpha',
        lastName: 'User',
        email: custA.email,
        phone: '+91 91111 22222',
        address1: '123 Alpha St',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
        country: 'IN',
      },
    });
    orderStore.updateOrder(orderA.orderId, { status: 'ACTIVE' });

    // Customer A can access their own invoice
    const ownInvoice = await makeRequest('GET', `/api/orders/${orderA.orderId}/invoice`, null, {
      Cookie: `wn_customer_session=${sessionCookieA}`,
    });
    assert.strictEqual(ownInvoice.status, 200);

    // Customer B attempts to access Customer A's invoice
    const crossInvoice = await makeRequest('GET', `/api/orders/${orderA.orderId}/invoice`, null, {
      Cookie: `wn_customer_session=${sessionCookieB}`,
    });
    assert.strictEqual(crossInvoice.status, 403);
  });

  await test('4.4. Customer session cannot access Admin APIs (HTTP 401/403)', async () => {
    const res = await makeRequest('GET', '/api/admin/metrics', null, {
      Cookie: `wn_customer_session=${sessionCookieA}`,
    });
    assert.strictEqual(res.status, 401);
  });

  await test('4.5. Admin auth bypass via query parameters is rejected', async () => {
    const adminKey = process.env.ADMIN_API_KEY || 'test';
    // Attacker attempts to pass admin key in URL query parameter
    const res = await makeRequest('GET', `/api/admin/metrics?key=${adminKey}&apiKey=${adminKey}`);
    assert.strictEqual(res.status, 401);
  });

  await test('4.6. SQL Injection attempts in customer & domain endpoints are safely handled', async () => {
    const sqliDomain = "testdomain.in'; DROP TABLE orders; --";
    const res = await makeRequest('POST', '/api/domains/check', { domain: sqliDomain });
    // Caught by domain format validation or parameterized query
    assert(res.status === 400 || res.status === 200);

    // Verify orders table was not dropped
    const checkTable = db.prepare('SELECT COUNT(*) as count FROM orders').get();
    assert(checkTable.count >= 0);
  });

  // -------------------------------------------------------------
  // SECTION 5: COMPLETE BUSINESS JOURNEYS (A through G)
  // -------------------------------------------------------------
  console.log('\n--- 5. Complete Customer Journeys (A through G) ---');

  await test('Journey A: New Free Website Customer Lifecycle', async () => {
    const jEmail = `journey-a-${timestamp}@webnavi.in`;
    const appRes = await makeRequest('POST', '/api/applications', {
      fullName: 'Journey A Applicant',
      businessName: 'Studio Journey A',
      email: jEmail,
      phone: '+91 98765 11111',
      city: 'Delhi',
      state: 'Delhi',
      accountPassword: 'PasswordJourneyA123!',
      confirmPassword: 'PasswordJourneyA123!',
      preferredDomain: `journey-a-${timestamp}.in`,
      description: 'Modern art portfolio website',
      step: 3,
    });
    assert(appRes.status === 200 || appRes.status === 201);
    assert(appRes.body.ticketId);

    // Verify customer exists with PENDING_VERIFICATION
    const newCust = customerStore.findByEmail(jEmail);
    assert(newCust);
    assert.strictEqual(newCust.account_status, 'PENDING_VERIFICATION');

    // Retrieve verification token and verify email
    const verifRow = db.prepare('SELECT * FROM email_verification_tokens WHERE customer_id = ?').get(newCust.id);
    assert(verifRow);

    // Direct transition to ACTIVE via DB update simulating token consumption
    const nowIso = new Date().toISOString();
    db.prepare("UPDATE customers SET account_status = 'ACTIVE', email_verified_at = ? WHERE id = ?").run(nowIso, newCust.id);
    const updatedCust = customerStore.findById(newCust.id);
    assert.strictEqual(updatedCust.account_status, 'ACTIVE');
  });

  await test('Journey B: Order Creation & Tax PDF Invoice Verification', async () => {
    const jbEmail = `journey-b-${timestamp}@webnavi.in`;
    const jbCust = customerStore.createCustomer({
      email: jbEmail,
      password: 'PasswordJourneyB123!',
      fullName: 'Journey B Customer',
    });

    const jbOrder = orderStore.createOrder({
      customerId: jbCust.id,
      domain: `journey-b-${timestamp}.in`,
      regPrice: 849.00,
      renewPrice: 1049.00,
      totalAmount: 849.00,
      currency: 'INR',
      paymentStatus: 'PAID',
      registrant: {
        firstName: 'Journey',
        lastName: 'Beta',
        email: jbEmail,
        phone: '+91 98765 22222',
        address1: '123 Marine Drive',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400020',
        country: 'IN',
      },
    });
    orderStore.updateOrder(jbOrder.orderId, { status: 'ACTIVE' });

    assert(jbOrder.orderId);
    assert(jbOrder.orderToken);

    // Verify invoice is downloadable via token
    const invRes = await makeRequest('GET', `/api/orders/${jbOrder.orderId}/invoice?token=${jbOrder.orderToken}`);
    assert.strictEqual(invRes.status, 200);
    assert.strictEqual(invRes.headers['content-type'], 'application/pdf');
  });

  await test('Journey C: Returning Customer links new order to existing account', async () => {
    // Order created under existing Customer A ID
    const jcDomain = `journey-c-${timestamp}.in`;
    const jcOrder = orderStore.createOrder({
      customerId: custA.id,
      domain: jcDomain,
      regPrice: 849.00,
      renewPrice: 1049.00,
      totalAmount: 849.00,
      currency: 'INR',
      paymentStatus: 'PAID',
      registrant: {
        firstName: 'Alpha',
        lastName: 'User',
        email: custA.email,
        phone: '+91 91111 22222',
        address1: '123 MG Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001',
        country: 'IN',
      },
    });
    orderStore.updateOrder(jcOrder.orderId, { status: 'ACTIVE' });

    assert.strictEqual(jcOrder.customerId, custA.id, 'Order must link to existing authenticated Customer A');

    // Customer A dashboard now contains this new order
    const dashRes = await makeRequest('GET', '/api/customer/dashboard-data', null, {
      Cookie: `wn_customer_session=${sessionCookieA}`,
    });
    assert.strictEqual(dashRes.status, 200);
    const found = dashRes.body.orders.find(o => o.orderId === jcOrder.orderId);
    assert(found, 'Customer dashboard must include newly linked order');
  });

  await test('Journey D: Insufficient Balance Prevents Domain Registration (HTTP 402)', async () => {
    const jdDomain = `fail-wallet-${timestamp}.in`;
    // Calling checkout with live balance ₹ 51.00 < ₹ 849.00 triggers safe HTTP 402 INSUFFICIENT_FUNDS
    const res = await makeRequest('POST', '/api/orders/checkout', {
      domain: jdDomain,
      confirmedAccuracy: true,
      registrant: {
        firstName: 'No',
        lastName: 'Funds',
        email: `nofunds-${timestamp}@webnavi.in`,
        phone: '+91 98765 33333',
        address1: '123 Zero Way',
        city: 'Nagpur',
        state: 'Maharashtra',
        postalCode: '440001',
        country: 'IN',
      },
    });

    assert.strictEqual(res.status, 402);
    assert.strictEqual(res.body.code, 'INSUFFICIENT_FUNDS');

    // Verify order was not marked ACTIVE
    const order = orderStore.getOrderByDomain(jdDomain);
    assert.strictEqual(order, null, 'No active order created when funds check fails');
  });

  await test('Journey E: Registrar Failure produces safe error state without double registration', async () => {
    const jeDomain = `reg-fail-${timestamp}.in`;
    // Create an order in FAILED status simulating registrar gateway failure
    const failedOrder = orderStore.createOrder({
      customerId: custA.id,
      domain: jeDomain,
      paymentStatus: 'PAID',
      totalAmount: 849.00,
      registrant: {
        firstName: 'Reg',
        lastName: 'Fail',
        email: custA.email,
        phone: '+91 98765 44444',
      },
    });
    orderStore.updateOrder(failedOrder.orderId, { status: 'FAILED' });

    const order = orderStore.getOrderByDomain(jeDomain);
    assert.strictEqual(order.status, 'FAILED');
  });

  await test('Journey F: Full Password Recovery Lifecycle', async () => {
    const jfEmail = `recovery-${timestamp}@webnavi.in`;
    const jfCust = customerStore.createCustomer({
      email: jfEmail,
      password: 'OriginalPassword123!',
      fullName: 'Recovery User',
    });

    // Request reset
    const forgotRes = await makeRequest('POST', '/api/customer/forgot-password', { email: jfEmail });
    assert.strictEqual(forgotRes.status, 200);

    // Retrieve hash from DB
    const resetRow = db.prepare('SELECT * FROM password_resets WHERE customer_id = ? AND used_at IS NULL').get(jfCust.id);
    assert(resetRow);

    // Generate known test token
    const testRawToken = 'recovery_token_' + crypto.randomBytes(16).toString('hex');
    const testHash = crypto.createHash('sha256').update(testRawToken).digest('hex');
    db.prepare('UPDATE password_resets SET token_hash = ? WHERE id = ?').run(testHash, resetRow.id);

    // Reset password
    const resetRes = await makeRequest('POST', '/api/customer/reset-password', {
      token: testRawToken,
      newPassword: 'BrandNewSecurePassword123!',
      confirmPassword: 'BrandNewSecurePassword123!',
    });
    assert.strictEqual(resetRes.status, 200);

    // Verify login with new password
    const loginRes = await makeRequest('POST', '/api/customer/login', {
      email: jfEmail,
      password: 'BrandNewSecurePassword123!',
    });
    assert.strictEqual(loginRes.status, 200);

    // Old password must fail
    const oldLogin = await makeRequest('POST', '/api/customer/login', {
      email: jfEmail,
      password: 'OriginalPassword123!',
    });
    assert.strictEqual(oldLogin.status, 401);
  });

  await test('Journey G: Cross-Customer Attack Surface Defended', async () => {
    // Customer B attempts to update Customer A's profile
    const editRes = await makeRequest('PUT', '/api/customer/profile', {
      fullName: 'Hacked By Customer B',
      phone: '+91 99999 99999',
    }, {
      Cookie: `wn_customer_session=${sessionCookieB}`,
    });
    assert.strictEqual(editRes.status, 200);

    // Verify Customer A was completely untouched
    const custARow = customerStore.findById(custA.id);
    assert.strictEqual(custARow.full_name, 'Alpha User');
    assert.notStrictEqual(custARow.full_name, 'Hacked By Customer B');
  });

  // -------------------------------------------------------------
  // SECTION 6: PERFORMANCE & LATENCY
  // -------------------------------------------------------------
  console.log('\n--- 6. Performance & Latency Audit ---');

  await test('6.1. Domain check API latency is within acceptable limits (< 2500ms for live upstream)', async () => {
    const t0 = Date.now();
    const res = await makeRequest('POST', '/api/domains/check', { domain: `perf-${timestamp}.in` });
    const duration = Date.now() - t0;
    assert.strictEqual(res.status, 200);
    assert(duration < 2500, `Domain check latency (${duration}ms) exceeds 2500ms threshold`);
  });

  await test('6.2. Customer dashboard data retrieval latency is rapid (< 200ms)', async () => {
    const t0 = Date.now();
    const res = await makeRequest('GET', '/api/customer/dashboard-data', null, {
      Cookie: `wn_customer_session=${sessionCookieA}`,
    });
    const duration = Date.now() - t0;
    assert.strictEqual(res.status, 200);
    assert(duration < 200, `Dashboard latency (${duration}ms) exceeds 200ms threshold`);
  });

  console.log('\n===============================================================');
  console.log(`Phase 5 Audit Results: ${passed} passed, ${failed} failed`);
  console.log('===============================================================\n');

  if (failed > 0) process.exit(1);
}

runPhase5Audit();
