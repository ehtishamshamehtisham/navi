/**
 * WebNavi Customer Accounts & Authentication Automated Test Suite
 * Comprehensive verification of all 16 test cases from Phase 9.
 */

const assert = require('assert');

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

async function request(path, options = {}) {
  const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
  const res = await fetch(url, options);
  let json = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    json = await res.json();
  }
  return { status: res.status, headers: res.headers, json };
}

function getCookie(headers, cookieName) {
  const raw = headers.get('set-cookie');
  if (!raw) return null;
  const match = raw.match(new RegExp(`${cookieName}=([^;]+)`));
  return match ? match[1] : null;
}

async function runTests() {
  console.log('===============================================================');
  console.log('WebNavi Customer Accounts & Authentication Test Suite');
  console.log('===============================================================\n');

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      process.stdout.write(`• ${name}... `);
      await fn();
      console.log('✓ PASSED');
      passed++;
    } catch (err) {
      console.log('✗ FAILED');
      console.error(`  Error: ${err.message}`);
      failed++;
    }
  }

  const testEmail1 = `client-${Date.now()}@example-craft.in`;
  const testPass1 = 'StrongPass123!';
  let customer1Id = null;
  let sessionCookie1 = null;

  const testEmail2 = `buyer-${Date.now()}@domainventures.co`;
  const testPass2 = 'AnotherSecret99#';
  let customer2Id = null;
  let sessionCookie2 = null;

  // 1. Account creation through Free Website Application
  await test('1. Automatic Account Creation via Free Website Application', async () => {
    const res = await request('/api/applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Aarav Patel',
        email: testEmail1,
        phone: '+91 9876543210',
        city: 'Ahmedabad',
        state: 'Gujarat',
        businessName: 'Craft Handloom Studio',
        industry: 'Textiles & Craft',
        accountPassword: testPass1,
        confirmPassword: testPass1,
      }),
    });

    assert.strictEqual(res.status, 200, `Expected status 200, got ${res.status}`);
    assert.strictEqual(res.json.success, true);
    assert.strictEqual(res.json.accountCreated, true);
    assert.ok(res.json.ticketId, 'Missing ticketId');
    assert.ok(res.json.clientId, 'Missing clientId');
    assert.ok(res.json.customerId, 'Missing customerId');
    customer1Id = res.json.customerId;

    sessionCookie1 = getCookie(res.headers, 'wn_customer_session');
    assert.ok(sessionCookie1, 'Missing wn_customer_session Set-Cookie header');
  });

  // 2. Account creation through Domain Checkout
  await test('2. Automatic Account Creation via Domain Purchase / Checkout', async () => {
    // Note: Checkout checks live availability & wallet
    const randomSub = `craftbrands${Date.now().toString(36)}`;
    const domain = `${randomSub}.com`;

    const res = await request('/api/orders/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain,
        years: 1,
        confirmedAccuracy: true,
        accountEmail: testEmail2,
        accountPassword: testPass2,
        confirmPassword: testPass2,
        registrant: {
          firstName: 'Meera',
          lastName: 'Sharma',
          email: testEmail2,
          phone: '+91 9876500000',
          address1: '12 Cyber City Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          country: 'IN',
        },
      }),
    });

    // In local sandbox, wallet or live check might result in either 200 (active), 402 (insufficient wallet), or 500
    // However, if it got past account creation, customer record should exist!
    const { getDb } = require('./services/db');
    const db = getDb();
    const createdCust = db.prepare('SELECT * FROM customers WHERE email = ?').get(testEmail2);
    assert.ok(createdCust, 'Customer account was not created for testEmail2');
    customer2Id = createdCust.id;
    assert.strictEqual(createdCust.email, testEmail2);
  });

  // 3. Existing email behavior in Free Website Application
  await test('3. Duplicate Email in Free Website App returns HTTP 409 ACCOUNT_EXISTS', async () => {
    const res = await request('/api/applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Imposter Attempt',
        email: testEmail1, // already exists
        phone: '+91 9999999999',
        city: 'Mumbai',
        state: 'Maharashtra',
        businessName: 'Copycat Studio',
        accountPassword: 'Password123!',
      }),
    });

    assert.strictEqual(res.status, 409, `Expected 409, got ${res.status}`);
    assert.strictEqual(res.json.code, 'ACCOUNT_EXISTS');
  });

  // 4. Existing email behavior in Domain Checkout
  await test('4. Duplicate Email in Domain Checkout returns HTTP 409 ACCOUNT_EXISTS', async () => {
    const res = await request('/api/orders/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: `testdup${Date.now()}.com`,
        years: 1,
        confirmedAccuracy: true,
        accountEmail: testEmail1, // already exists!
        accountPassword: 'SomePassword123!',
        registrant: {
          firstName: 'Someone',
          lastName: 'Else',
          email: testEmail1,
          phone: '+91 9876512345',
          address1: '10 High Street',
          city: 'Pune',
          state: 'MH',
          postalCode: '411001',
          country: 'IN',
        },
      }),
    });

    assert.strictEqual(res.status, 409, `Expected 409, got ${res.status}`);
    assert.strictEqual(res.json.code, 'ACCOUNT_EXISTS');
  });

  // 5. Association of application with authenticated customer session
  await test('5. Application association with authenticated customer session', async () => {
    const res = await request('/api/applications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `wn_customer_session=${sessionCookie1}`,
      },
      body: JSON.stringify({
        fullName: 'Aarav Patel',
        email: testEmail1,
        phone: '+91 9876543210',
        city: 'Ahmedabad',
        state: 'Gujarat',
        businessName: 'Craft Handloom Studio - Second Branch',
        industry: 'Retail & E-commerce',
      }),
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.customerId, customer1Id);
    assert.strictEqual(res.json.accountCreated, false, 'Should not recreate account');
  });

  // 6. Successful customer sign-in with correct password
  await test('6. Successful customer sign-in (POST /api/customer/login)', async () => {
    const res = await request('/api/customer/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail1,
        password: testPass1,
        rememberMe: true,
      }),
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.success, true);
    assert.strictEqual(res.json.customer.email, testEmail1);
    const newCookie = getCookie(res.headers, 'wn_customer_session');
    assert.ok(newCookie, 'Should issue wn_customer_session cookie');
    sessionCookie1 = newCookie;
  });

  // 7. Failed customer sign-in with incorrect password
  await test('7. Failed customer sign-in with incorrect password', async () => {
    const res = await request('/api/customer/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail1,
        password: 'CompletelyWrongPassword123!',
      }),
    });

    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.json.code, 'INVALID_CREDENTIALS');
  });

  // 8. Forgot password request and token generation
  let resetToken = null;
  await test('8. Password reset request (POST /api/customer/forgot-password)', async () => {
    const res = await request('/api/customer/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail1 }),
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.success, true);
    assert.ok(res.json.resetToken, 'Missing resetToken in dev response');
    resetToken = res.json.resetToken;
  });

  // 9. Password reset with valid single-use token
  const newPass1 = 'BrandNewPassword2026!';
  await test('9. Password reset with valid token (POST /api/customer/reset-password)', async () => {
    const res = await request('/api/customer/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: resetToken,
        newPassword: newPass1,
        confirmPassword: newPass1,
      }),
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.success, true);

    // Verify login with new password works
    const loginRes = await request('/api/customer/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail1, password: newPass1 }),
    });
    assert.strictEqual(loginRes.status, 200);
    sessionCookie1 = getCookie(loginRes.headers, 'wn_customer_session');
  });

  // 10. Attempted reuse of already-used password reset token
  await test('10. Reject reuse of already-used reset token', async () => {
    const res = await request('/api/customer/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: resetToken,
        newPassword: 'AnotherPassword333!',
        confirmPassword: 'AnotherPassword333!',
      }),
    });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.success, false);
  });

  // 11. Attempted reset with invalid or expired token
  await test('11. Reject invalid / forged reset token', async () => {
    const res = await request('/api/customer/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: 'invalid-forged-random-token-xyz',
        newPassword: 'AnotherPassword333!',
        confirmPassword: 'AnotherPassword333!',
      }),
    });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.success, false);
  });

  // 12. Access to customer dashboard when unauthenticated (401)
  await test('12. Protected customer endpoint rejects unauthenticated caller with 401', async () => {
    const res = await request('/api/customer/dashboard-data');
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.json.code, 'UNAUTHORIZED');
  });

  // 13. Access to customer dashboard when authenticated (200 + real customer data)
  await test('13. Authenticated customer dashboard returns isolated data', async () => {
    const res = await request('/api/customer/dashboard-data', {
      headers: { 'Cookie': `wn_customer_session=${sessionCookie1}` },
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.success, true);
    assert.strictEqual(res.json.customer.id, customer1Id);
    assert.strictEqual(res.json.customer.email, testEmail1);
    assert.ok(Array.isArray(res.json.applications));
    assert.ok(res.json.applications.length >= 2, 'Customer 1 should have at least 2 linked applications');
  });

  // 14. Customer profile update
  await test('14. Update customer profile (PUT /api/customer/profile)', async () => {
    const res = await request('/api/customer/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `wn_customer_session=${sessionCookie1}`,
      },
      body: JSON.stringify({
        fullName: 'Aarav K. Patel',
        phone: '+91 98765 99999',
      }),
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.customer.fullName, 'Aarav K. Patel');
    assert.strictEqual(res.json.customer.phone, '+91 98765 99999');
    assert.strictEqual(res.json.customer.email, testEmail1, 'Email must remain immutable');
  });

  // 15. Customer password change
  const finalPass1 = 'UltraSecure2026Password!';
  await test('15. Change customer password (POST /api/customer/change-password)', async () => {
    const res = await request('/api/customer/change-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `wn_customer_session=${sessionCookie1}`,
      },
      body: JSON.stringify({
        currentPassword: newPass1,
        newPassword: finalPass1,
        confirmPassword: finalPass1,
      }),
    });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.success, true);
    sessionCookie1 = getCookie(res.headers, 'wn_customer_session');
  });

  // 16. Sign out / session revocation
  await test('16. Customer sign out (POST /api/customer/logout) revokes session', async () => {
    const logoutRes = await request('/api/customer/logout', {
      method: 'POST',
      headers: { 'Cookie': `wn_customer_session=${sessionCookie1}` },
    });

    assert.strictEqual(logoutRes.status, 200);

    // After logout, accessing dashboard with the old session must return 401
    const checkRes = await request('/api/customer/dashboard-data', {
      headers: { 'Cookie': `wn_customer_session=${sessionCookie1}` },
    });
    assert.strictEqual(checkRes.status, 401, 'Revoked session should be rejected with 401');
  });

  console.log('\n===============================================================');
  console.log(`Test Results: ${passed} passed, ${failed} failed`);
  console.log('===============================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

