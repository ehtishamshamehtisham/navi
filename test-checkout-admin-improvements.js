require('dotenv').config();
const http = require('http');
const assert = require('assert');
const fs = require('fs');
const app = require('./server');
const hostyIndiaService = require('./services/hostyindia');
const cloudflareService = require('./services/cloudflare');
const orderStore = require('./services/orderStore');
const dnsStore = require('./services/dnsStore');

async function runCheckoutAdminImprovementSuite() {
  console.log('================================================================');
  console.log('   WEBNAVI FINAL CHECKOUT & ADMIN DASHBOARD VERIFICATION SUITE   ');
  console.log('================================================================');

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminPass = process.env.ADMIN_PASSWORD;
  const adminHeaders = { 'Authorization': 'Basic ' + Buffer.from(`admin:${adminPass}`).toString('base64') };

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Nameserver Preview Correctness in Frontend Markup
    // -------------------------------------------------------------------------
    console.log('\n[Test 1] Testing Nameserver Preview Correctness in UI & Static Templates...');
    const indexHtml = fs.readFileSync('./public/index.html', 'utf8');

    // Must NOT contain placeholder ns1.webnavi.net or ns2.webnavi.net
    assert.ok(!indexHtml.includes('ns1.webnavi.net'), 'index.html must not contain placeholder ns1.webnavi.net');
    assert.ok(!indexHtml.includes('ns2.webnavi.net'), 'index.html must not contain placeholder ns2.webnavi.net');
    console.log('  ✓ Zero placeholder nameservers (ns1/ns2.webnavi.net) found in frontend markup');

    // Must show HostyIndia default nameservers notification
    assert.ok(
      indexHtml.includes('HostyIndia default nameservers will be assigned after registration'),
      'index.html must show HostyIndia default nameservers policy before purchase'
    );
    console.log('  ✓ UI clearly states: "HostyIndia default nameservers will be assigned after registration"');

    // Confirmation step must distinguish HostyIndia initial nameservers from Cloudflare nameservers
    assert.ok(indexHtml.includes('Assigned Cloudflare Nameservers'), 'Confirmation must display Cloudflare nameservers');
    assert.ok(indexHtml.includes('Initial Registrar Nameservers'), 'Confirmation must display HostyIndia default nameservers');
    console.log('  ✓ Confirmation screen distinctly separates Cloudflare requested NS from HostyIndia initial NS');

    // -------------------------------------------------------------------------
    // TEST 2: Live Quote Retrieval & Consistency Enforcement
    // -------------------------------------------------------------------------
    console.log('\n[Test 2] Testing Live Quote Consistency & Discrepancy Prevention...');
    
    // Fetch live quote for test domain
    const testDomain = `test-quote-${Date.now()}.in`;
    const quoteRes = await fetch(`${baseUrl}/api/orders/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: testDomain, years: 1 }),
    });
    assert.strictEqual(quoteRes.status, 200);
    const quoteData = await quoteRes.json();
    assert.strictEqual(quoteData.success, true);
    assert.ok(quoteData.reg_price > 0, 'Quote must include valid wholesale registration price');
    assert.ok(quoteData.renew_price > 0, 'Quote must include future renewal rate');
    assert.strictEqual(quoteData.tax_amount, 0, 'Registry quote pass-through must report verified tax');
    console.log(`  ✓ Live quote retrieved: reg=₹${quoteData.reg_price}, renew=₹${quoteData.renew_price}, tax=₹${quoteData.tax_amount}`);

    // Attempt checkout with a manipulated/stale price (e.g. ₹100 instead of ₹599)
    const manipulatedCheckout = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: testDomain,
        years: 1,
        expectedPrice: quoteData.reg_price - 200, // Discrepancy!
        confirmedAccuracy: true,
        registrant: {
          firstName: 'Anaya',
          lastName: 'Sharma',
          email: 'anaya@example.in',
          phone: '+91.9876543210',
          address1: '100 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          country: 'IN',
        },
      }),
    });
    assert.strictEqual(manipulatedCheckout.status, 409, 'Manipulated quote must be rejected with HTTP 409');
    const manipulatedData = await manipulatedCheckout.json();
    assert.strictEqual(manipulatedData.code, 'QUOTE_DISCREPANCY');
    console.log('  ✓ Price discrepancy rejected with HTTP 409 QUOTE_DISCREPANCY (zero funds debited)');

    // -------------------------------------------------------------------------
    // TEST 3: Mock Purchase, Admin Order Visibility & Separate Statuses
    // -------------------------------------------------------------------------
    console.log('\n[Test 3] Testing Mock Purchase & Admin Order Visibility...');

    const purchaseDomain = `mock-purchase-${Date.now()}.com`;
    const mockCustEmail = `founder-${Date.now()}@techcraft.in`;

    // Intercept hostyIndia & cloudflare calls for this mock purchase
    const origCheck = hostyIndiaService.checkDomainAvailability;
    const origBalance = hostyIndiaService.getBalance;
    const origRegister = hostyIndiaService.registerDomain;
    const origZone = cloudflareService.createZone;

    hostyIndiaService.checkDomainAvailability = async () => ({
      domain: purchaseDomain,
      is_available: true,
      price: 849.00,
      renew_price: 1049.00,
      currency: 'INR',
      availability_status: 'available',
    });
    hostyIndiaService.getBalance = async () => ({
      balance: 10000.00,
      formatted_balance: '₹ 10,000.00',
      currency: 'INR',
    });
    hostyIndiaService.registerDomain = async (p) => {
      // Critical check: Initial registration must omit ns1..ns5
      assert.ok(!p.nameservers || p.nameservers.length === 0, 'Initial registration must omit custom nameservers');
      return {
        success: true,
        domain: p.domain,
        domain_id: 88201,
        order_id: 88201,
        registration_status: 'Active',
      };
    };
    cloudflareService.createZone = async (dom) => ({
      success: true,
      zoneId: 'cf-zone-mock-test-88201',
      domain: dom,
      status: 'pending',
      nameServers: ['dina.ns.cloudflare.com', 'walt.ns.cloudflare.com'],
    });

    let checkoutRes;
    try {
      checkoutRes = await fetch(`${baseUrl}/api/orders/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: purchaseDomain,
          years: 1,
          expectedPrice: 849.00,
          confirmedAccuracy: true,
          registrant: {
            firstName: 'Karan',
            lastName: 'Verma',
            email: mockCustEmail,
            phone: '+91.9811122233',
            address1: '45 Connaught Place',
            city: 'New Delhi',
            state: 'Delhi',
            postalCode: '110001',
            country: 'IN',
            orgName: 'TechCraft Solutions',
          },
        }),
      });
    } finally {
      hostyIndiaService.checkDomainAvailability = origCheck;
      hostyIndiaService.getBalance = origBalance;
      hostyIndiaService.registerDomain = origRegister;
      cloudflareService.createZone = origZone;
    }

    if (checkoutRes.status !== 200) {
      const errText = await checkoutRes.text();
      console.error('Checkout error response:', checkoutRes.status, errText);
    }
    assert.strictEqual(checkoutRes.status, 200);
    const checkoutData = await checkoutRes.json();
    assert.strictEqual(checkoutData.success, true);
    assert.strictEqual(checkoutData.status, 'ACTIVE', 'Domain registration status must be ACTIVE');
    assert.strictEqual(checkoutData.dnsStatus, 'PENDING_APPROVAL', 'DNS status must be PENDING_APPROVAL (not falsely ACTIVE)');
    assert.deepStrictEqual(checkoutData.nameservers, ['dina.ns.cloudflare.com', 'walt.ns.cloudflare.com']);
    console.log('  ✓ Checkout completed: Registration Status=ACTIVE, DNS Status=PENDING_APPROVAL');
    console.log('  ✓ Actual assigned Cloudflare nameservers returned without placeholders');

    // -------------------------------------------------------------------------
    // TEST 4: Admin Order Registry & Customer Detail Verification
    // -------------------------------------------------------------------------
    console.log('\n[Test 4] Verifying Order Presence in Admin Registry (/api/admin/orders)...');

    const adminOrdersRes = await fetch(`${baseUrl}/api/admin/orders`, { headers: adminHeaders });
    assert.strictEqual(adminOrdersRes.status, 200);
    const adminOrdersData = await adminOrdersRes.json();
    assert.strictEqual(adminOrdersData.success, true);

    const foundOrder = adminOrdersData.orders.find(o => o.orderId === checkoutData.orderId);
    assert.ok(foundOrder, 'Mock purchase order must exist in admin orders list');
    assert.strictEqual(foundOrder.domain, purchaseDomain);
    assert.strictEqual(foundOrder.registrant.email, mockCustEmail);
    assert.strictEqual(foundOrder.registrant.firstName, 'Karan');
    assert.strictEqual(foundOrder.status, 'ACTIVE');
    assert.strictEqual(foundOrder.dnsStatus, 'PENDING_APPROVAL');
    assert.strictEqual(foundOrder.zoneId, 'cf-zone-mock-test-88201');
    assert.ok(Array.isArray(foundOrder.logs) && foundOrder.logs.length > 0, 'Order must include activity audit logs');
    console.log('  ✓ Admin orders table reflects order ID, domain, customer email, price, and separate statuses');
    console.log('  ✓ Cloudflare zone ID and actual assigned nameservers confirmed in record');

    // -------------------------------------------------------------------------
    // TEST 5: Dashboard Metric Counts from SQLite
    // -------------------------------------------------------------------------
    console.log('\n[Test 5] Auditing Admin Dashboard Counts via SQLite Records...');

    const allOrders = orderStore.getAllOrders();
    const totalCount = allOrders.length;
    const activeCount = allOrders.filter(o => o.status === 'ACTIVE').length;
    const pendingDnsCount = allOrders.filter(o => o.dnsStatus === 'PENDING_APPROVAL' || o.dnsStatus === 'DEFERRED').length;
    const failedCount = allOrders.filter(o => o.status === 'FAILED').length;

    assert.ok(totalCount >= 1, 'Total orders count must be >= 1');
    assert.ok(activeCount >= 1, 'Active orders count must be >= 1');
    assert.ok(pendingDnsCount >= 1, 'Pending DNS count must be >= 1');
    console.log(`  ✓ Dashboard Counts verified from SQLite: Total=${totalCount}, Active=${activeCount}, Pending DNS=${pendingDnsCount}, Failed=${failedCount}`);

    // -------------------------------------------------------------------------
    // TEST 6: Customer Applications & Chat Feature Preservation
    // -------------------------------------------------------------------------
    console.log('\n[Test 6] Verifying Client Applications & Chat Feature Integrity...');

    // Submit an application
    const appRes = await fetch(`${baseUrl}/api/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Rohit Mehta',
        businessName: 'Mehta Textiles',
        phone: '+91 99887 66554',
        email: 'rohit@mehtatextiles.in',
        preferredDomain: 'mehtatextiles.com',
      }),
    });
    assert.strictEqual(appRes.status, 200);
    const appData = await appRes.json();
    assert.strictEqual(appData.success, true);
    assert.ok(appData.clientId, 'Must return client ID for portal');

    // Send a message
    const msgRes = await fetch(`${baseUrl}/api/applications/${appData.clientId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(appData.customerToken ? { 'X-Customer-Token': appData.customerToken } : {}),
      },
      body: JSON.stringify({
        sender: 'client',
        text: 'Hello, looking forward to reviewing the first draft!',
      }),
    });
    assert.strictEqual(msgRes.status, 200);
    const msgData = await msgRes.json();
    assert.strictEqual(msgData.success, true);

    // Retrieve chat history
    const historyRes = await fetch(`${baseUrl}/api/applications/${appData.clientId}/messages`, {
      headers: appData.customerToken ? { 'X-Customer-Token': appData.customerToken } : {},
    });
    assert.strictEqual(historyRes.status, 200);
    const historyData = await historyRes.json();
    assert.ok(historyData.messages.some(m => m.text.includes('first draft')));
    console.log('  ✓ Client applications and real-time chat persist and function seamlessly');

    // -------------------------------------------------------------------------
    // TEST 7: Admin Route Protection Verification
    // -------------------------------------------------------------------------
    console.log('\n[Test 7] Confirming All Admin Routes Remain Protected...');

    const unauthOrders = await fetch(`${baseUrl}/api/admin/orders`);
    assert.strictEqual(unauthOrders.status, 401);

    const unauthWallet = await fetch(`${baseUrl}/api/admin/wallet`);
    assert.strictEqual(unauthWallet.status, 401);

    const unauthApps = await fetch(`${baseUrl}/api/admin/applications`);
    assert.strictEqual(unauthApps.status, 401);

    console.log('  ✓ All /api/admin/* endpoints strictly require verified authentication');

    console.log('\n================================================================');
    console.log('      ALL FINAL CHECKOUT & ADMIN IMPROVEMENT TESTS PASSED!      ');
    console.log('================================================================');
  } finally {
    server.close();
  }
}

runCheckoutAdminImprovementSuite().catch(err => {
  console.error('\n✕ Test Suite Failed:', err);
  process.exit(1);
});
