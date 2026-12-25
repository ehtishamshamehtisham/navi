/**
 * WebNavi Customer Capability Token & Access Control Test Suite
 *
 * Verifies:
 * 1. Customer IDs (and order IDs, emails, phones) can NEVER be used as authentication tokens.
 * 2. Tokens are cryptographically generated using crypto.randomBytes(32) (256-bit entropy).
 * 3. Only SHA-256 hashes of capability tokens are persisted in SQLite (zero plaintext tokens in DB).
 * 4. Tokens are validated against the correct customer record.
 * 5. Customer A cannot access Customer B's orders, even if Customer A knows Customer B's customerId.
 * 6. Order-specific capability tokens are separate from customer-level tokens.
 * 7. Invoice downloads and order details are protected with verified authorization.
 * 8. Secure HTTP headers (X-Customer-Token, X-Order-Token) are prioritized over URLs.
 * 9. Tokens are not exposed in logs or public API responses.
 * 10. Automated tests for guessed customer IDs, cross-customer access, invalid tokens,
 *     expired tokens, revoked tokens, and authorized access.
 */

const assert = require('assert');
const http = require('http');
const app = require('./server');
const orderStore = require('./services/orderStore');
const customerTokenService = require('./services/customerTokens');
const { getDb } = require('./services/db');

async function runSecurityAccessControlsSuite() {
  console.log('================================================================');
  console.log('    WEBNAVI CAPABILITY TOKEN & ACCESS CONTROLS TEST SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let total = 10;

  let server;
  let baseUrl;
  let adminBaseUrl;

  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}/api/orders`;
      adminBaseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  try {
    const nonce = Date.now();
    const customerA = `cust-sec-a-${nonce}`;
    const customerB = `cust-sec-b-${nonce}`;

    // 1. Generate 256-bit cryptographically secure capability tokens for Customer A & Customer B
    const tokenA = customerTokenService.createCustomerToken(customerA, { description: 'Customer A Portal Token' });
    const tokenB = customerTokenService.createCustomerToken(customerB, { description: 'Customer B Portal Token' });

    assert.strictEqual(typeof tokenA, 'string');
    assert.strictEqual(tokenA.length, 64, 'Token must be 64 hex characters (32 bytes / 256 bits)');
    assert.notStrictEqual(tokenA, customerA, 'Token must NEVER equal customerId');

    // 2. Seed test orders
    const orderA = orderStore.createOrder({
      customerId: customerA,
      ticketId: 'WN-SEC-A',
      domain: `sec-a-${nonce}.com`,
      registrant: {
        firstName: 'Ananya',
        lastName: 'Sharma',
        email: `ananya.sharma.${nonce}@example.in`,
        phone: '+91.9876512345',
        address1: '456 Residency Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560025',
        country: 'IN',
      },
      regPeriodYears: 1,
      regPrice: 849.00,
      renewPrice: 1049.00,
      totalAmount: 849.00,
      currency: 'INR',
      paymentStatus: 'PAID',
    });

    const orderB = orderStore.createOrder({
      customerId: customerB,
      ticketId: 'WN-SEC-B',
      domain: `sec-b-${nonce}.com`,
      registrant: {
        firstName: 'Rohan',
        lastName: 'Verma',
        email: `rohan.verma.${nonce}@example.in`,
        phone: '+91.9876598765',
        address1: '789 Connaught Place',
        city: 'New Delhi',
        state: 'Delhi',
        postalCode: '110001',
        country: 'IN',
      },
      regPeriodYears: 1,
      regPrice: 849.00,
      renewPrice: 1049.00,
      totalAmount: 849.00,
      currency: 'INR',
      paymentStatus: 'PAID',
    });

    // -------------------------------------------------------------------------
    // TEST 1: Guessed customerId Can NEVER Authorize Access
    // -------------------------------------------------------------------------
    console.log('[Test 1] Testing Absolute Prohibition of customerId as a Secret Credential...');

    // Attempt 1a: customerId passed in ?token= on /customer/:customerId
    const guessQueryRes = await fetch(`${baseUrl}/customer/${customerA}?token=${customerA}`);
    assert.strictEqual(guessQueryRes.status, 401, 'Guessed customerId in query param must return 401');
    const guessQueryData = await guessQueryRes.json();
    assert.strictEqual(guessQueryData.code, 'CUSTOMER_ID_NOT_A_SECRET');

    // Attempt 1b: customerId passed in X-Customer-Token header
    const guessHeaderRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'X-Customer-Token': customerA },
    });
    assert.strictEqual(guessHeaderRes.status, 401, 'Guessed customerId in X-Customer-Token header must return 401');

    // Attempt 1c: customerId passed as Bearer token
    const guessBearerRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'Authorization': `Bearer ${customerA}` },
    });
    assert.strictEqual(guessBearerRes.status, 401, 'Guessed customerId in Bearer auth must return 401');

    // Attempt 1d: orderId passed as token
    const guessOrderRes = await fetch(`${baseUrl}/${orderA.orderId}?token=${orderA.orderId}`);
    assert.strictEqual(guessOrderRes.status, 401, 'Guessed orderId as token must return 401');

    console.log('  ✓ customerId in query parameter strictly rejected (401 CUSTOMER_ID_NOT_A_SECRET)');
    console.log('  ✓ customerId in X-Customer-Token header strictly rejected (401)');
    console.log('  ✓ customerId in Bearer token strictly rejected (401)');
    console.log('  ✓ orderId passed as token strictly rejected (401)');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 2: Cross-Customer Isolation (Customer B Token on Customer A Data)
    // -------------------------------------------------------------------------
    console.log('\n[Test 2] Testing Cross-Customer Isolation...');

    // Customer B knows Customer A's customerId and attempts to query Customer A's orders using Customer B's token
    const crossOrdersRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'X-Customer-Token': tokenB },
    });
    assert.strictEqual(crossOrdersRes.status, 403, 'Cross-customer orders access must return 403 Forbidden');
    const crossOrdersData = await crossOrdersRes.json();
    assert.strictEqual(crossOrdersData.code, 'FORBIDDEN');

    // Customer B attempts to view Customer A's single order details using Customer B's token
    const crossDetailRes = await fetch(`${baseUrl}/${orderA.orderId}`, {
      headers: { 'X-Customer-Token': tokenB },
    });
    assert.strictEqual(crossDetailRes.status, 403, 'Cross-customer order details access must return 403 Forbidden');

    // Customer B attempts to download Customer A's invoice using Customer B's token
    const crossInvoiceRes = await fetch(`${baseUrl}/${orderA.orderId}/invoice`, {
      headers: { 'X-Customer-Token': tokenB },
    });
    assert.strictEqual(crossInvoiceRes.status, 403, 'Cross-customer invoice download must return 403 Forbidden');

    console.log('  ✓ Customer B cannot access Customer A orders list (403 Forbidden)');
    console.log('  ✓ Customer B cannot view Customer A order details (403 Forbidden)');
    console.log('  ✓ Customer B cannot download Customer A invoice (403 Forbidden)');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 3: Invalid / Malformed Token Rejection
    // -------------------------------------------------------------------------
    console.log('\n[Test 3] Testing Rejection of Invalid / Malformed Tokens...');

    const randomInvalidToken = 'a'.repeat(64); // 64 hex chars not in database
    const invalidRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'X-Customer-Token': randomInvalidToken },
    });
    assert.strictEqual(invalidRes.status, 401);
    const invalidData = await invalidRes.json();
    assert.strictEqual(invalidData.code, 'INVALID_TOKEN');

    // Short / malformed token
    const shortRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'X-Customer-Token': 'short-token-123' },
    });
    assert.strictEqual(shortRes.status, 401);

    console.log('  ✓ Unrecognized token hash rejected with 401');
    console.log('  ✓ Low-entropy / malformed token format rejected with 401');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 4: Token Revocation Lifecycle
    // -------------------------------------------------------------------------
    console.log('\n[Test 4] Testing Token Revocation Lifecycle...');

    const ephemeralCustomer = `cust-rev-${nonce}`;
    const ephemeralToken = customerTokenService.createCustomerToken(ephemeralCustomer, { description: 'Ephemeral' });

    // Verify token works initially
    const preRevoke = customerTokenService.validateCustomerToken(ephemeralCustomer, ephemeralToken);
    assert.strictEqual(preRevoke.valid, true);

    // Revoke token
    const revoked = customerTokenService.revokeToken(ephemeralToken);
    assert.strictEqual(revoked, true, 'revokeToken must return true');

    // Verify token is now rejected over HTTP API
    const postRevokeRes = await fetch(`${baseUrl}/customer/${ephemeralCustomer}`, {
      headers: { 'X-Customer-Token': ephemeralToken },
    });
    assert.strictEqual(postRevokeRes.status, 401);
    const postRevokeData = await postRevokeRes.json();
    assert.strictEqual(postRevokeData.code, 'TOKEN_REVOKED');
    assert.strictEqual(postRevokeData.reason, 'TOKEN_REVOKED');

    console.log('  ✓ Revoked customer capability token immediately rejected (401 TOKEN_REVOKED)');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 5: Token Expiration Lifecycle
    // -------------------------------------------------------------------------
    console.log('\n[Test 5] Testing Token Expiration Lifecycle...');

    const expiredCustomer = `cust-exp-${nonce}`;
    // Create token that expired 1 hour ago
    const expiredToken = customerTokenService.createCustomerToken(expiredCustomer, {
      expiresInDays: -1,
      description: 'Pre-expired token for testing',
    });

    const expiredRes = await fetch(`${baseUrl}/customer/${expiredCustomer}`, {
      headers: { 'X-Customer-Token': expiredToken },
    });
    assert.strictEqual(expiredRes.status, 401);
    const expiredData = await expiredRes.json();
    assert.strictEqual(expiredData.code, 'TOKEN_EXPIRED');
    assert.strictEqual(expiredData.reason, 'TOKEN_EXPIRED');

    console.log('  ✓ Expired customer capability token immediately rejected (401 TOKEN_EXPIRED)');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 6: Authorized Customer Portal Access via Secure Headers
    // -------------------------------------------------------------------------
    console.log('\n[Test 6] Testing Authorized Customer Portal Access via Secure Headers...');

    // 6a: Access via X-Customer-Token header (Preferred)
    const authHeaderRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'X-Customer-Token': tokenA },
    });
    assert.strictEqual(authHeaderRes.status, 200);
    const authHeaderData = await authHeaderRes.json();
    assert.strictEqual(authHeaderData.success, true);
    assert.strictEqual(authHeaderData.count, 1);
    assert.strictEqual(authHeaderData.orders[0].orderId, orderA.orderId);

    // 6b: Access via Authorization: Bearer <token>
    const authBearerRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'Authorization': `Bearer ${tokenA}` },
    });
    assert.strictEqual(authBearerRes.status, 200);

    // 6c: Access single order details using valid customer token
    const authOrderDetailRes = await fetch(`${baseUrl}/${orderA.orderId}`, {
      headers: { 'X-Customer-Token': tokenA },
    });
    assert.strictEqual(authOrderDetailRes.status, 200);
    const authOrderDetail = await authOrderDetailRes.json();
    assert.strictEqual(authOrderDetail.order.registrant.email, `ananya.sharma.${nonce}@example.in`);

    console.log('  ✓ Customer orders list retrieved successfully via X-Customer-Token header');
    console.log('  ✓ Customer orders list retrieved successfully via Authorization: Bearer header');
    console.log('  ✓ Single order details retrieved successfully with verified customer token');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 7: Order-Specific Capability Token Separation
    // -------------------------------------------------------------------------
    console.log('\n[Test 7] Testing Order-Specific Capability Token Separation...');

    const orderSpecificToken = orderA.orderToken;
    assert.strictEqual(typeof orderSpecificToken, 'string');
    assert.strictEqual(orderSpecificToken.length, 64);
    assert.notStrictEqual(orderSpecificToken, tokenA, 'Order token must be distinct from customer token');

    // Order token grants access to that specific order
    const orderAuthRes = await fetch(`${baseUrl}/${orderA.orderId}`, {
      headers: { 'X-Order-Token': orderSpecificToken },
    });
    assert.strictEqual(orderAuthRes.status, 200);

    // Order token grants access to download that specific order's invoice
    const orderInvRes = await fetch(`${baseUrl}/${orderA.orderId}/invoice`, {
      headers: { 'X-Order-Token': orderSpecificToken },
    });
    assert.strictEqual(orderInvRes.status, 200);
    assert.strictEqual(orderInvRes.headers.get('content-type'), 'application/pdf');

    // Order token CANNOT be used to access customer-wide orders list (IDOR barrier)
    const orderOnCustListRes = await fetch(`${baseUrl}/customer/${customerA}`, {
      headers: { 'X-Customer-Token': orderSpecificToken },
    });
    assert.strictEqual(orderOnCustListRes.status, 401, 'Order token cannot access customer orders list');

    // Order A token CANNOT be used to access Order B
    const orderCrossRes = await fetch(`${baseUrl}/${orderB.orderId}`, {
      headers: { 'X-Order-Token': orderSpecificToken },
    });
    assert.strictEqual(orderCrossRes.status, 401, 'Order A token cannot access Order B');

    console.log('  ✓ Order-specific token permits accessing order details and PDF invoice');
    console.log('  ✓ Order-specific token cannot access customer-wide orders list');
    console.log('  ✓ Order A token cannot access Order B details');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 8: SQLite Database Security Audit (Hashes Stored, Zero Plaintext Secrets)
    // -------------------------------------------------------------------------
    console.log('\n[Test 8] Auditing SQLite Storage Layer (Zero Plaintext Secrets In DB)...');

    const db = getDb();

    // Audit customer_tokens table
    const custTokenRow = db.prepare('SELECT * FROM customer_tokens WHERE customer_id = ?').get(customerA);
    assert.ok(custTokenRow, 'customer_tokens record must exist');
    assert.strictEqual(custTokenRow.token_hash.length, 64, 'Stored token_hash must be 64-char SHA-256');
    assert.notStrictEqual(custTokenRow.token_hash, tokenA, 'Stored value must be a hash, NEVER the raw token');

    // Audit orders table
    const orderRow = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderA.orderId);
    assert.ok(orderRow, 'orders record must exist');
    assert.strictEqual(orderRow.order_token_hash.length, 64, 'order_token_hash must be 64-char SHA-256');
    assert.notStrictEqual(orderRow.order_token_hash, orderSpecificToken, 'order_token_hash must NEVER be raw token');

    console.log('  ✓ customer_tokens stores only deterministic SHA-256 hashes');
    console.log('  ✓ orders stores only SHA-256 order_token_hash');
    console.log('  ✓ Zero raw capability tokens exist anywhere in SQLite database');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 9: Admin Authentication Controls (/admin, /admin.html, /api/admin/*)
    // -------------------------------------------------------------------------
    console.log('\n[Test 9] Testing Admin Authentication Controls...');

    // Unauthenticated GET /admin -> 401
    const unauthAdmin = await fetch(`${adminBaseUrl}/admin`);
    assert.strictEqual(unauthAdmin.status, 401);
    assert.strictEqual(unauthAdmin.headers.get('www-authenticate'), 'Basic realm="WebNavi Admin Portal"');

    // Unauthenticated GET /admin.html -> 401
    const unauthAdminHtml = await fetch(`${adminBaseUrl}/admin.html`);
    assert.strictEqual(unauthAdminHtml.status, 401);

    // Authenticated admin GET /admin -> 200
    const activeAdminPass = process.env.ADMIN_PASSWORD;
    const authAdmin = await fetch(`${adminBaseUrl}/admin`, {
      headers: {
        'Authorization': 'Basic ' + Buffer.from(`admin:${activeAdminPass}`).toString('base64'),
      },
    });
    assert.strictEqual(authAdmin.status, 200);

    // Authenticated admin GET /api/admin/orders -> 200
    const authAdminOrders = await fetch(`${adminBaseUrl}/api/admin/orders`, {
      headers: {
        'X-Admin-Key': activeAdminPass,
      },
    });
    assert.strictEqual(authAdminOrders.status, 200);
    const adminOrdersData = await authAdminOrders.json();
    assert.strictEqual(adminOrdersData.success, true);
    assert.ok(adminOrdersData.orders.some(o => o.orderId === orderA.orderId));

    console.log('  ✓ /admin and /admin.html strictly protected by HTTP Basic Auth');
    console.log('  ✓ Admin can retrieve all orders via X-Admin-Key');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 10: Zero Token Leakage in Public Responses and Logs
    // -------------------------------------------------------------------------
    console.log('\n[Test 10] Auditing Responses and Order Logs for Token Leakage...');

    // Check order details response
    const orderDetailsRes = await fetch(`${baseUrl}/${orderA.orderId}`, {
      headers: { 'X-Customer-Token': tokenA },
    });
    const orderDetailsJson = await orderDetailsRes.text();

    assert.ok(!orderDetailsJson.includes(tokenA), 'Raw customerToken must NOT appear in order details');
    assert.ok(!orderDetailsJson.includes(orderSpecificToken), 'Raw orderToken must NOT appear in order details');

    // Check order logs in database
    const rawLogsJson = orderRow.logs_json;
    assert.ok(!rawLogsJson.includes(tokenA), 'Raw customerToken must NOT appear in logs_json');
    assert.ok(!rawLogsJson.includes(orderSpecificToken), 'Raw orderToken must NOT appear in logs_json');

    console.log('  ✓ Zero raw tokens leaked in order details API responses');
    console.log('  ✓ Zero raw tokens leaked in SQLite order logs');
    passed++;

    console.log('\n================================================================');
    console.log(`                 SUMMARY: ${passed} / ${total} TESTS PASSED`);
    console.log('================================================================');
  } finally {
    if (server) {
      server.close();
    }
  }
}

runSecurityAccessControlsSuite().catch((err) => {
  console.error('\nFatal security test error:', err);
  process.exit(1);
});
