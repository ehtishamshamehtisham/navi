require('dotenv').config();
const http = require('http');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = require('./server');

async function runAdminLoginSuite() {
  console.log('================================================================');
  console.log('    WEBNAVI FINAL ADMIN CREDENTIAL & ZERO-EXPOSURE TEST SUITE   ');
  console.log('================================================================');

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const currentAdminPass = process.env.ADMIN_PASSWORD;
  assert.ok(currentAdminPass && currentAdminPass.length >= 32, 'ADMIN_PASSWORD must be configured in .env with high entropy');
  const oldDisclosedKey1 = 'webnavi-admin-2026';
  const oldDisclosedKey2 = 'wn_adm_2536ff825fbdd964d4017b33908ddda6b8e6ca49c61c5af3';

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Zero Frontend Credential Exposure Audit
    // -------------------------------------------------------------------------
    console.log('\n[Test 1] Auditing Frontend & API for Zero Credential Exposure...');
    
    // Check in-browser login page markup
    const browserNavRes = await fetch(`${baseUrl}/admin`, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        'Sec-Fetch-Dest': 'document',
      },
    });
    assert.strictEqual(browserNavRes.status, 200, 'Browser document navigation must return 200 OK');
    assert.strictEqual(browserNavRes.headers.get('www-authenticate'), null, 'Must NOT send WWW-Authenticate header to browser');
    const browserHtml = await browserNavRes.text();

    // Verify absolutely no password, key, or auto-fill secret is rendered
    assert.ok(!browserHtml.includes(currentAdminPass), 'Admin password must NEVER be in rendered HTML');
    assert.ok(!browserHtml.includes(oldDisclosedKey1), 'Old key must not be in rendered HTML');
    assert.ok(!browserHtml.includes(oldDisclosedKey2), 'Rotated key must not be in rendered HTML');
    assert.ok(!browserHtml.includes('Auto-fill Localhost Secret'), 'Auto-fill secret button must be completely removed');
    assert.ok(!browserHtml.includes('fillLocalCreds'), 'fillLocalCreds function must be completely removed');
    assert.ok(!browserHtml.includes('wn_adm_'), 'No wn_adm_ prefixes allowed in rendered HTML');

    // Audit public static files
    const publicFiles = ['index.html', 'free-website.html', 'application.html', 'admin.html', 'js/app.js', 'css/style.css'];
    for (const relFile of publicFiles) {
      const fullPath = path.join(__dirname, 'public', relFile);
      if (fs.existsSync(fullPath)) {
        const fileContent = fs.readFileSync(fullPath, 'utf8');
        assert.ok(!fileContent.includes(currentAdminPass), `${relFile} must NOT contain ADMIN_PASSWORD`);
        assert.ok(!fileContent.includes(oldDisclosedKey1), `${relFile} must NOT contain old key`);
        assert.ok(!fileContent.includes(oldDisclosedKey2), `${relFile} must NOT contain rotated key`);
        assert.ok(!fileContent.includes('wn_adm_'), `${relFile} must NOT contain wn_adm_ tokens`);
      }
    }
    console.log('  ✓ Zero admin credentials exposed in rendered HTML or static frontend assets');
    console.log('  ✓ Auto-fill button and client helper functions completely eliminated');

    // -------------------------------------------------------------------------
    // TEST 2: Unauthenticated /admin (API / Non-browser client)
    // -------------------------------------------------------------------------
    console.log('\n[Test 2] Testing Unauthenticated /admin (API client)...');
    const unauthRes = await fetch(`${baseUrl}/admin`);
    assert.strictEqual(unauthRes.status, 401);
    assert.strictEqual(unauthRes.headers.get('www-authenticate'), 'Basic realm="WebNavi Admin Portal"');
    console.log('  ✓ Returns 401 with WWW-Authenticate for non-browser/test clients');

    // -------------------------------------------------------------------------
    // TEST 3: Unauthorized Access to All Admin API Endpoints
    // -------------------------------------------------------------------------
    console.log('\n[Test 3] Testing Unauthorized Admin API Endpoints (/api/admin/*)...');
    const endpoints = [
      { method: 'GET', url: `${baseUrl}/api/admin/orders` },
      { method: 'GET', url: `${baseUrl}/api/admin/wallet` },
      { method: 'GET', url: `${baseUrl}/api/admin/applications` },
      { method: 'POST', url: `${baseUrl}/api/admin/orders/ORD-TEST/sync` },
      { method: 'GET', url: `${baseUrl}/api/admin/orders/ORD-TEST/nameservers` },
    ];
    for (const ep of endpoints) {
      const res = await fetch(ep.url, { method: ep.method });
      assert.strictEqual(res.status, 401, `${ep.method} ${ep.url} must return 401 when unauthorized`);
    }
    console.log('  ✓ All 5 admin endpoints strictly reject unauthenticated requests with 401');

    // -------------------------------------------------------------------------
    // TEST 4: Strict Rejection of URL Query Parameter Authentication
    // -------------------------------------------------------------------------
    console.log('\n[Test 4] Testing Query Parameter Bypass Rejection (?key=..., ?password=..., ?token=...)...');
    const queryUrls = [
      `${baseUrl}/admin?key=${encodeURIComponent(currentAdminPass)}`,
      `${baseUrl}/admin.html?key=${encodeURIComponent(currentAdminPass)}`,
      `${baseUrl}/api/admin/orders?key=${encodeURIComponent(currentAdminPass)}`,
      `${baseUrl}/api/admin/orders?password=${encodeURIComponent(currentAdminPass)}`,
      `${baseUrl}/api/admin/orders?token=${encodeURIComponent(currentAdminPass)}`,
    ];
    for (const qUrl of queryUrls) {
      const qRes = await fetch(qUrl);
      assert.strictEqual(qRes.status, 401, `Query parameter authentication must be rejected for ${qUrl}`);
      const setCookie = qRes.headers.get('set-cookie');
      assert.ok(!setCookie || !setCookie.includes('wn_admin_token='), 'Must not issue cookie via query params');
    }
    console.log('  ✓ Query parameter authentication strictly rejected across all routes');

    // -------------------------------------------------------------------------
    // TEST 5: Strict Rejection of Revoked / Disclosed Passwords
    // -------------------------------------------------------------------------
    console.log('\n[Test 5] Testing Rejection of Disclosed / Revoked Credentials...');
    for (const revokedKey of [oldDisclosedKey1, oldDisclosedKey2]) {
      const res = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: revokedKey }),
      });
      assert.strictEqual(res.status, 401, `Revoked key ${revokedKey.substring(0, 10)}... must be rejected`);
    }
    console.log('  ✓ All previously disclosed passwords strictly rejected with 401');

    // -------------------------------------------------------------------------
    // TEST 6: Strict Rejection of Username Typo Tolerance (Exact Username Required)
    // -------------------------------------------------------------------------
    console.log('\n[Test 6] Testing Exact Username Requirement (No Typo Tolerance)...');
    const typoUsernames = ['admiin', 'administrator', 'ADMIN', 'admin ', ' root', 'user'];
    for (const typoUser of typoUsernames) {
      const typoLoginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: typoUser, password: currentAdminPass }),
      });
      assert.strictEqual(typoLoginRes.status, 401, `Username "${typoUser}" must be rejected`);

      const typoBasicRes = await fetch(`${baseUrl}/admin`, {
        headers: {
          'Authorization': 'Basic ' + Buffer.from(`${typoUser}:${currentAdminPass}`).toString('base64'),
        },
      });
      assert.strictEqual(typoBasicRes.status, 401, `Basic Auth with "${typoUser}" must be rejected`);
    }
    console.log('  ✓ Typo tolerance completely removed: only exact configured username accepted');

    // -------------------------------------------------------------------------
    // TEST 7: Authorized Login API Sets HTTP-Only Cookie
    // -------------------------------------------------------------------------
    console.log('\n[Test 7] Testing Valid Login & HTTP-Only Session Cookie Issuance...');
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: currentAdminPass }),
    });
    assert.strictEqual(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.strictEqual(loginData.success, true);
    
    const setCookieHeader = loginRes.headers.get('set-cookie');
    assert.ok(setCookieHeader && setCookieHeader.includes('wn_admin_token='), 'Must set wn_admin_token cookie');
    assert.ok(setCookieHeader.toLowerCase().includes('httponly'), 'Cookie must be HttpOnly');
    assert.ok(setCookieHeader.toLowerCase().includes('samesite=lax'), 'Cookie must be SameSite=Lax');
    console.log('  ✓ In-browser login API sets secure HttpOnly session cookie and returns 200');

    const sessionCookie = setCookieHeader.split(';')[0];

    // -------------------------------------------------------------------------
    // TEST 8: Session Cookie Grants Access to Portal and Admin APIs
    // -------------------------------------------------------------------------
    console.log('\n[Test 8] Testing Portal & API Access with Session Cookie...');
    const authAdminRes = await fetch(`${baseUrl}/admin`, {
      headers: { 'Cookie': sessionCookie },
    });
    assert.strictEqual(authAdminRes.status, 200);
    const authAdminHtml = await authAdminRes.text();
    assert.ok(authAdminHtml.includes('Admin Portal — WebNavi Lead Architects'), 'Must load full admin portal');

    const apiCookieRes = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { 'Cookie': sessionCookie },
    });
    assert.strictEqual(apiCookieRes.status, 200);
    const apiData = await apiCookieRes.json();
    assert.strictEqual(apiData.success, true);
    console.log('  ✓ Valid session cookie grants immediate access to Admin Portal and APIs');

    // -------------------------------------------------------------------------
    // TEST 9: Logout Invalidates Session and Clears Cookie
    // -------------------------------------------------------------------------
    console.log('\n[Test 9] Testing Admin Logout API (/api/admin/logout)...');
    const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: { 'Cookie': sessionCookie },
      redirect: 'manual',
    });
    assert.strictEqual(logoutRes.status, 302, 'Logout must redirect to /admin');
    const clearedCookie = logoutRes.headers.get('set-cookie');
    assert.ok(clearedCookie && (clearedCookie.includes('wn_admin_token=;') || clearedCookie.includes('Max-Age=0') || clearedCookie.includes('Expires=')), 'Must clear session cookie');

    // Verify session token is invalidated on server
    const postLogoutApi = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { 'Cookie': sessionCookie },
    });
    assert.strictEqual(postLogoutApi.status, 401, 'Revoked session cookie must return 401');
    console.log('  ✓ Logout revokes session in memory and clears browser cookie');

    console.log('\n================================================================');
    console.log('      ALL 9 ADMIN CREDENTIAL & SECURITY AUDIT TESTS PASSED      ');
    console.log('================================================================');
  } finally {
    server.close();
  }
}

runAdminLoginSuite().catch(err => {
  console.error('\n✕ Suite failed:', err);
  process.exit(1);
});
