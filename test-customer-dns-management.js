/**
 * Verification Test: Customer Self-Service DNS Management & Ownership Protection
 */

const http = require('http');
const assert = require('assert');
const customerStore = require('./services/customerStore');
const orderStore = require('./services/orderStore');
const dnsStore = require('./services/dnsStore');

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

async function runDnsTest() {
  console.log('===============================================================');
  console.log('Customer Self-Service DNS Management & Security Test');
  console.log('===============================================================\n');

  const ts = Date.now();
  const domainA = `dns-cust-${ts}.in`;

  // 1. Create Customer A & Customer B
  const custA = customerStore.createCustomer({
    email: `cust-a-dns-${ts}@webnavi.in`,
    password: 'Password123!',
    fullName: 'DNS Tester Alpha',
  });
  const custB = customerStore.createCustomer({
    email: `cust-b-dns-${ts}@webnavi.in`,
    password: 'Password123!',
    fullName: 'DNS Tester Beta',
  });

  // Login both
  const loginA = await makeRequest('POST', '/api/customer/login', { email: custA.email, password: 'Password123!' });
  const cookieA = extractCookie(loginA.headers, 'wn_customer_session');
  assert(cookieA, 'Customer A session cookie must exist');

  const loginB = await makeRequest('POST', '/api/customer/login', { email: custB.email, password: 'Password123!' });
  const cookieB = extractCookie(loginB.headers, 'wn_customer_session');
  assert(cookieB, 'Customer B session cookie must exist');

  // Create order and zone for Customer A
  const orderA = orderStore.createOrder({
    customerId: custA.id,
    domain: domainA,
    paymentStatus: 'PAID',
    registrant: {
      firstName: 'Alpha',
      lastName: 'Tester',
      email: custA.email,
      phone: '+91 99999 00000',
    },
  });
  orderStore.updateOrder(orderA.orderId, { status: 'ACTIVE' });

  dnsStore.upsertZone({
    domain: domainA,
    orderId: orderA.orderId,
    customerId: custA.id,
    status: 'active',
    nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
  });

  // Test 1: Unauthenticated request rejected
  const unauthRes = await makeRequest('GET', `/api/dns/customer/domain/${domainA}/records`);
  assert(unauthRes.status === 401 || unauthRes.status === 403, 'Unauthenticated DNS request must be rejected');
  console.log('• 1. Unauthenticated DNS request rejected... ✓ PASSED');

  // Test 2: Customer B accessing Customer A's DNS rejected (403 CROSS_CUSTOMER_FORBIDDEN)
  const crossRes = await makeRequest('GET', `/api/dns/customer/domain/${domainA}/records`, null, {
    Cookie: `wn_customer_session=${cookieB}`,
  });
  assert.strictEqual(crossRes.status, 403, 'Cross-customer DNS access must be denied with 403');
  console.log('• 2. Cross-customer DNS access denied with HTTP 403... ✓ PASSED');

  // Test 3: Customer A listing DNS records succeeds
  const listRes = await makeRequest('GET', `/api/dns/customer/domain/${domainA}/records`, null, {
    Cookie: `wn_customer_session=${cookieA}`,
  });
  assert.strictEqual(listRes.status, 200);
  assert.strictEqual(listRes.body.domain, domainA);
  assert(Array.isArray(listRes.body.records));
  console.log('• 3. Customer A successfully lists DNS records for own domain... ✓ PASSED');

  // Test 4: Customer A adds an A record
  const addRes = await makeRequest('POST', `/api/dns/customer/domain/${domainA}/records`, {
    type: 'A',
    name: '@',
    content: '185.199.108.153',
    ttl: 300,
  }, {
    Cookie: `wn_customer_session=${cookieA}`,
  });
  assert.strictEqual(addRes.status, 200);
  assert(addRes.body.record);
  assert.strictEqual(addRes.body.record.type, 'A');
  const recordId = addRes.body.record.id;
  console.log('• 4. Customer A successfully creates DNS A record... ✓ PASSED');

  // Test 5: Customer B attempting to delete Customer A record is denied
  const crossDel = await makeRequest('DELETE', `/api/dns/customer/domain/${domainA}/records/${recordId}`, null, {
    Cookie: `wn_customer_session=${cookieB}`,
  });
  assert.strictEqual(crossDel.status, 403);
  console.log('• 5. Cross-customer DNS record deletion denied with HTTP 403... ✓ PASSED');

  // Test 6: Customer A deletes own record
  const delRes = await makeRequest('DELETE', `/api/dns/customer/domain/${domainA}/records/${recordId}`, null, {
    Cookie: `wn_customer_session=${cookieA}`,
  });
  assert.strictEqual(delRes.status, 200);
  console.log('• 6. Customer A successfully deletes own DNS record... ✓ PASSED');

  console.log('\n===============================================================');
  console.log('Customer DNS Management & Security: ALL CHECKS PASSED');
  console.log('===============================================================\n');
}

runDnsTest().catch(err => {
  console.error('Test FAILED:', err);
  process.exit(1);
});

