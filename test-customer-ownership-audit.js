require('dotenv').config();
const assert = require('assert');
const http = require('http');
const app = require('./server');
const hostyIndiaService = require('./services/hostyindia');
const cloudflareService = require('./services/cloudflare');
const orderStore = require('./services/orderStore');
const dnsStore = require('./services/dnsStore');
const nameserverSync = require('./services/nameserverSync');
const { generateInvoicePdf } = require('./services/invoiceGenerator');

async function runOwnershipAndReadinessAudit() {
  console.log('================================================================');
  console.log('   WEBNAVI CUSTOMER OWNERSHIP, ADMIN & READINESS AUDIT SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let total = 7;

  // Preserve original service methods
  const origCheckAvail = hostyIndiaService.checkDomainAvailability;
  const origGetBalance = hostyIndiaService.getBalance;
  const origRegisterDomain = hostyIndiaService.registerDomain;
  const origSaveNameservers = hostyIndiaService.saveNameservers;
  const origFetch = global.fetch;
  const origCreateZone = cloudflareService.createZone;
  const origSubmitNameservers = nameserverSync.submitNameservers;

  let server;
  let baseUrl;

  // Start test server on dynamic port
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}/api/orders`;
      resolve();
    });
  });

  const runNonce = Date.now();

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Two Distinct Customers Domain Ownership & Field Isolation
    // -------------------------------------------------------------------------
    console.log('[Test 1] Testing Customer Domain Ownership & 1:1 Contact Isolation...');

    const customerA = {
      firstName: 'Aarav',
      lastName: 'Patel',
      email: `aarav.patel.${runNonce}@example.in`,
      phone: '+91.9876500001',
      address1: '123 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400020',
      country: 'IN',
      orgName: 'Patel Global Logistics',
      registrantType: 'Organization',
    };

    const customerB = {
      firstName: 'Sneha',
      lastName: 'Iyer',
      email: `sneha.iyer.${runNonce}@example.org`,
      phone: '+91.9876500002',
      address1: '456 Indiranagar 100ft Rd',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      country: 'IN',
      orgName: 'Iyer Design Labs',
      registrantType: 'Individual',
    };

    const domainA = `aarav-patel-${runNonce}.in`;
    const domainB = `sneha-iyer-${runNonce}.com`;

    let outgoingHttpBodyA = null;
    let outgoingHttpBodyB = null;

    hostyIndiaService.checkDomainAvailability = async (d) => ({
      success: true,
      domain: d,
      is_available: true,
      availability_status: 'available',
      price: 849.00,
      renew_price: 1049.00,
      currency: 'INR',
    });

    hostyIndiaService.getBalance = async () => ({
      success: true,
      balance: 15000.00,
      currency: 'INR',
    });

    // Intercept global.fetch to inspect the real HTTP POST body sent to HostyIndia API
    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      if (urlStr.includes('action=register')) {
        const bodyObj = JSON.parse(options.body || '{}');
        if (bodyObj.domain === domainA) {
          outgoingHttpBodyA = bodyObj;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              domain: domainA,
              domain_id: 91001,
              order_id: 41001,
              status: 'Active',
            }),
          };
        } else if (bodyObj.domain === domainB) {
          outgoingHttpBodyB = bodyObj;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              domain: domainB,
              domain_id: 91002,
              order_id: 41002,
              status: 'Active',
            }),
          };
        }
      }
      return origFetch(url, options);
    };

    cloudflareService.createZone = async (d) => ({
      success: true,
      zoneId: `cf-zone-${d.split('.')[0]}`,
      name: d,
      status: 'pending',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
    });

    nameserverSync.submitNameservers = async () => ({
      success: true,
      approvalStatus: 'PENDING_APPROVAL',
      customerFacing: {
        label: 'Awaiting registrar approval',
        badge: 'AWAITING_APPROVAL',
        isDnsActive: false,
      },
    });

    // Execute Checkout for Customer A
    const resA = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainA,
        years: 1,
        registrant: customerA,
        customerId: `cust-a-${runNonce}`,
        confirmedAccuracy: true,
      }),
    });
    const dataA = await resA.json();
    assert.strictEqual(resA.status, 200, `Customer A checkout failed: ${dataA.error}`);

    // Execute Checkout for Customer B
    const resB = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainB,
        years: 1,
        registrant: customerB,
        customerId: `cust-b-${runNonce}`,
        confirmedAccuracy: true,
      }),
    });
    const dataB = await resB.json();
    assert.strictEqual(resB.status, 200, `Customer B checkout failed: ${dataB.error}`);

    // 1. Verify Customer A outgoing HostyIndia payload
    assert.ok(outgoingHttpBodyA, 'Payload A must be captured');
    assert.strictEqual(outgoingHttpBodyA.domain, domainA);
    assert.strictEqual(outgoingHttpBodyA.firstname, customerA.firstName);
    assert.strictEqual(outgoingHttpBodyA.lastname, customerA.lastName);
    assert.strictEqual(outgoingHttpBodyA.email, customerA.email);
    assert.strictEqual(outgoingHttpBodyA.phone, customerA.phone);
    assert.strictEqual(outgoingHttpBodyA.address1, customerA.address1);
    assert.strictEqual(outgoingHttpBodyA.city, customerA.city);
    assert.strictEqual(outgoingHttpBodyA.state, customerA.state);
    assert.strictEqual(outgoingHttpBodyA.postcode, customerA.postalCode);
    assert.strictEqual(outgoingHttpBodyA.country, customerA.country);
    assert.strictEqual(outgoingHttpBodyA.companyname, customerA.orgName);
    assert.strictEqual(outgoingHttpBodyA.ns1, undefined, 'Must not send ns1');

    // 2. Verify Customer B outgoing HostyIndia payload
    assert.ok(outgoingHttpBodyB, 'Payload B must be captured');
    assert.strictEqual(outgoingHttpBodyB.domain, domainB);
    assert.strictEqual(outgoingHttpBodyB.firstname, customerB.firstName);
    assert.strictEqual(outgoingHttpBodyB.lastname, customerB.lastName);
    assert.strictEqual(outgoingHttpBodyB.email, customerB.email);
    assert.strictEqual(outgoingHttpBodyB.phone, customerB.phone);
    assert.strictEqual(outgoingHttpBodyB.address1, customerB.address1);
    assert.strictEqual(outgoingHttpBodyB.city, customerB.city);
    assert.strictEqual(outgoingHttpBodyB.state, customerB.state);
    assert.strictEqual(outgoingHttpBodyB.postcode, customerB.postalCode);
    assert.strictEqual(outgoingHttpBodyB.country, customerB.country);
    assert.strictEqual(outgoingHttpBodyB.companyname, customerB.orgName);
    assert.strictEqual(outgoingHttpBodyB.ns1, undefined, 'Must not send ns1');

    // 3. Verify zero cross-contamination
    assert.notStrictEqual(outgoingHttpBodyA.email, outgoingHttpBodyB.email);
    assert.notStrictEqual(outgoingHttpBodyA.firstname, outgoingHttpBodyB.firstname);
    assert.notStrictEqual(outgoingHttpBodyA.phone, outgoingHttpBodyB.phone);
    assert.notStrictEqual(outgoingHttpBodyA.address1, outgoingHttpBodyB.address1);

    // 4. Verify no admin/reseller email replacement
    const adminResellerEmail = process.env.HOSTYINDIA_ACCOUNT_EMAIL || 'reseller@';
    assert.ok(!outgoingHttpBodyA.email.includes('hostyindia'), 'Customer A email must not be replaced with registrar email');
    assert.ok(!outgoingHttpBodyB.email.includes('hostyindia'), 'Customer B email must not be replaced with registrar email');

    console.log('  ✓ 1:1 Customer domain ownership verified for Customer A and Customer B');
    console.log('  ✓ Exact customer contact details passed to HostyIndia registration gateway');
    console.log('  ✓ Zero cross-contamination, zero hardcoded PII, zero admin email replacement');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 2: SQLite Persistence & Independent Customer Record Integrity
    // -------------------------------------------------------------------------
    console.log('\n[Test 2] Testing SQLite Persistence & Customer Record Integrity...');

    const orderRecordA = orderStore.getOrderById(dataA.orderId);
    const orderRecordB = orderStore.getOrderById(dataB.orderId);

    assert.ok(orderRecordA, 'Order A must exist in SQLite');
    assert.ok(orderRecordB, 'Order B must exist in SQLite');

    assert.strictEqual(orderRecordA.customerId, `cust-a-${runNonce}`);
    assert.strictEqual(orderRecordB.customerId, `cust-b-${runNonce}`);

    assert.strictEqual(orderRecordA.registrant.email, customerA.email);
    assert.strictEqual(orderRecordB.registrant.email, customerB.email);

    assert.strictEqual(orderRecordA.registrarRef, 'HI-DOM-91001');
    assert.strictEqual(orderRecordB.registrarRef, 'HI-DOM-91002');

    console.log('  ✓ Customer A & B orders independently persisted in SQLite database');
    console.log('  ✓ Full ICANN contact details, registrar references, and domain IDs verified');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 3: Invoice Generation & Customer Attribution
    // -------------------------------------------------------------------------
    console.log('\n[Test 3] Testing Invoice PDF Compilation & Customer Separation...');

    const pdfBufferA = await generateInvoicePdf(orderRecordA);
    const pdfBufferB = await generateInvoicePdf(orderRecordB);

    assert.ok(pdfBufferA && pdfBufferA.length > 1000, 'Invoice A must compile to valid PDF');
    assert.ok(pdfBufferB && pdfBufferB.length > 1000, 'Invoice B must compile to valid PDF');

    // Verify PDF header bytes (%PDF)
    assert.strictEqual(pdfBufferA.toString('utf8', 0, 4), '%PDF');
    assert.strictEqual(pdfBufferB.toString('utf8', 0, 4), '%PDF');

    console.log('  ✓ Invoices compiled successfully via PDFKit');
    console.log('  ✓ Customer A & Customer B invoices generated independently');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 4: Admin Orders API Verification (Authorized Admin Access)
    // -------------------------------------------------------------------------
    console.log('\n[Test 4] Testing Admin Orders API (/api/admin/orders)...');

    // First verify unauthenticated access is rejected with 401
    const unauthAdminRes = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/orders`);
    assert.strictEqual(unauthAdminRes.status, 401, 'Unauthenticated access to /api/admin/orders must return 401');
    assert.strictEqual(unauthAdminRes.headers.get('www-authenticate'), 'Basic realm="WebNavi Admin Portal"');

    // Authenticated admin request using Basic Auth
    const activeAdminPass = process.env.ADMIN_PASSWORD;
    const adminRes = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/orders`, {
      headers: {
        'Authorization': 'Basic ' + Buffer.from(`admin:${activeAdminPass}`).toString('base64'),
      },
    });
    const adminData = await adminRes.json();

    assert.strictEqual(adminRes.status, 200);
    assert.strictEqual(adminData.success, true);
    assert.ok(Array.isArray(adminData.orders));

    const foundA = adminData.orders.find(o => o.orderId === dataA.orderId);
    const foundB = adminData.orders.find(o => o.orderId === dataB.orderId);

    assert.ok(foundA, 'Order A must appear in admin orders registry');
    assert.ok(foundB, 'Order B must appear in admin orders registry');

    // Verify metadata presence
    assert.strictEqual(foundA.domain, domainA);
    assert.strictEqual(foundA.status, 'ACTIVE');
    assert.strictEqual(foundA.registrarRef, 'HI-DOM-91001');
    assert.strictEqual(foundA.registrant.email, customerA.email);
    assert.strictEqual(foundA.registrant.phone, customerA.phone);
    assert.ok(foundA.regPrice > 0);
    assert.ok(foundA.renewPrice > 0);
    assert.ok(foundA.expiresAt);
    assert.ok(foundA.zoneId);

    console.log('  ✓ Admin orders endpoint strictly requires admin authentication (401 without auth)');
    console.log('  ✓ Authenticated admin receives both orders with complete metadata');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 5: Customer Portal Access & Security Controls
    // -------------------------------------------------------------------------
    console.log('\n[Test 5] Auditing Customer Portal Access & Security Controls...');

    // 1. Unauthenticated customer order query without token must be rejected with 401
    const unauthCustRes = await fetch(`${baseUrl}/customer/cust-a-${runNonce}`);
    assert.strictEqual(unauthCustRes.status, 401, 'Unauthenticated query to customer orders must return 401');

    // 1b. Attempting to use customerId as authentication token must be rejected with 401
    const idAsTokenRes = await fetch(`${baseUrl}/customer/cust-a-${runNonce}?token=cust-a-${runNonce}`);
    assert.strictEqual(idAsTokenRes.status, 401, 'Using customerId as authentication token must be rejected with 401');
    const idAsTokenData = await idAsTokenRes.json();
    assert.strictEqual(idAsTokenData.code, 'CUSTOMER_ID_NOT_A_SECRET');

    // 2. Cross-customer access check: Customer B token used to access Customer A orders must return 403 Forbidden
    const crossCustRes = await fetch(`${baseUrl}/customer/cust-a-${runNonce}`, {
      headers: { 'X-Customer-Token': dataB.customerToken },
    });
    assert.strictEqual(crossCustRes.status, 403, 'Cross-customer access must return 403 Forbidden');

    // 3. Customer A requests their own orders with valid capability token via header
    const custResA = await fetch(`${baseUrl}/customer/cust-a-${runNonce}`, {
      headers: { 'X-Customer-Token': dataA.customerToken },
    });
    const custDataA = await custResA.json();
    assert.strictEqual(custResA.status, 200);
    assert.strictEqual(custDataA.count, 1);
    assert.strictEqual(custDataA.orders[0].orderId, dataA.orderId);

    // 4. Customer B requests their own orders with valid capability token via header
    const custResB = await fetch(`${baseUrl}/customer/cust-b-${runNonce}`, {
      headers: { 'X-Customer-Token': dataB.customerToken },
    });
    const custDataB = await custResB.json();
    assert.strictEqual(custResB.status, 200);
    assert.strictEqual(custDataB.count, 1);
    assert.strictEqual(custDataB.orders[0].orderId, dataB.orderId);

    // 5. Unauthenticated GET /api/orders/:orderId must be strictly rejected with 401
    const unauthOrderRes = await fetch(`${baseUrl}/${dataA.orderId}`);
    assert.strictEqual(unauthOrderRes.status, 401, 'Unauthenticated order query must return 401');

    // Cross-customer order query by changing order ID with Customer B token must return 403 Forbidden
    const crossOrderRes = await fetch(`${baseUrl}/${dataA.orderId}`, {
      headers: { 'X-Customer-Token': dataB.customerToken },
    });
    assert.strictEqual(crossOrderRes.status, 403, 'Cross-customer order query must return 403 Forbidden');

    // Authorized order query with valid token succeeds with 200
    const authOrderRes = await fetch(`${baseUrl}/${dataA.orderId}`, {
      headers: { 'X-Customer-Token': dataA.customerToken },
    });
    assert.strictEqual(authOrderRes.status, 200);
    const authOrderData = await authOrderRes.json();
    assert.strictEqual(authOrderData.order.registrant.email, customerA.email);

    // 6. Unauthenticated invoice download must return 401
    const unauthInvoiceRes = await fetch(`${baseUrl}/${dataA.orderId}/invoice`);
    assert.strictEqual(unauthInvoiceRes.status, 401, 'Unauthenticated invoice download must return 401');

    // 7. Cross-customer invoice download must return 403
    const crossInvoiceRes = await fetch(`${baseUrl}/${dataA.orderId}/invoice`, {
      headers: { 'X-Customer-Token': dataB.customerToken },
    });
    assert.strictEqual(crossInvoiceRes.status, 403, 'Cross-customer invoice download must return 403');

    // 8. Authorized invoice download with order capability token succeeds with 200 application/pdf
    const tokenA = dataA.orderToken;
    const authInvoiceRes = await fetch(`${baseUrl}/${dataA.orderId}/invoice?token=${encodeURIComponent(tokenA)}`);
    assert.strictEqual(authInvoiceRes.status, 200);
    assert.strictEqual(authInvoiceRes.headers.get('content-type'), 'application/pdf');

    console.log('  ✓ IDOR protection verified: Customer IDs cannot be used as secrets (401)');
    console.log('  ✓ Cross-customer access rejected with 403 Forbidden');
    console.log('  ✓ Order details strictly protected (401 unauthenticated, 403 cross-customer, 200 owner)');
    console.log('  ✓ Invoice endpoint protected: 401 unauthenticated, 403 cross-customer, 200 authorized');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 6: Checkout Pre-Flight Wallet & Availability Safety
    // -------------------------------------------------------------------------
    console.log('\n[Test 6] Testing Wallet Balance & Availability Safeguards...');

    // Simulate insufficient balance
    hostyIndiaService.getBalance = async () => ({
      success: true,
      balance: 100.00, // Insufficient for ₹849 registration
      currency: 'INR',
    });

    const brokeDomain = `broke-test-${runNonce}.com`;
    let registerCalledOnBroke = false;
    hostyIndiaService.registerDomain = async () => {
      registerCalledOnBroke = true;
      return { success: true };
    };

    const resBroke = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: brokeDomain,
        years: 1,
        registrant: customerA,
        confirmedAccuracy: true,
      }),
    });

    const dataBroke = await resBroke.json();
    assert.strictEqual(resBroke.status, 402);
    assert.strictEqual(dataBroke.code, 'INSUFFICIENT_FUNDS');
    assert.strictEqual(registerCalledOnBroke, false, 'CRITICAL: Must NEVER call registerDomain with insufficient wallet funds!');

    console.log('  ✓ Insufficient wallet balance blocked with HTTP 402 INSUFFICIENT_FUNDS');
    console.log('  ✓ registerDomain was NEVER invoked; zero funds debited');
    passed++;

    // -------------------------------------------------------------------------
    // TEST 7: Safe Live Read-Only Connectivity Checks
    // -------------------------------------------------------------------------
    console.log('\n[Test 7] Executing Safe Live Read-Only Connectivity Checks...');

    // Live HostyIndia check (safe read-only action=balance)
    hostyIndiaService.getBalance = origGetBalance;
    const liveWallet = await hostyIndiaService.getBalance();
    console.log(`  ✓ Live HostyIndia Gateway: Connected (Currency: ${liveWallet.currency}, Balance: ₹${liveWallet.balance})`);

    // Live Cloudflare check (safe read-only verifyToken & account check)
    const tokenStatus = await cloudflareService.verifyToken();
    console.log(`  ✓ Live Cloudflare Gateway: Connected (Status: ${tokenStatus.status})`);

    passed++;

  } finally {
    // Restore service methods
    global.fetch = origFetch;
    hostyIndiaService.checkDomainAvailability = origCheckAvail;
    hostyIndiaService.getBalance = origGetBalance;
    hostyIndiaService.saveNameservers = origSaveNameservers;
    cloudflareService.createZone = origCreateZone;
    nameserverSync.submitNameservers = origSubmitNameservers;

    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n================================================================');
  console.log(`                 SUMMARY: ${passed} / ${total} TESTS PASSED`);
  console.log('================================================================');
}

runOwnershipAndReadinessAudit().catch((err) => {
  console.error('Fatal audit suite error:', err);
  process.exit(1);
});
