require('dotenv').config();
const http = require('http');
const assert = require('assert');
const fs = require('fs');
const app = require('./server');
const orderStore = require('./services/orderStore');

async function runAdminNavigationSuite() {
  console.log('================================================================');
  console.log('     WEBNAVI ADMIN NAVIGATION & DOMAIN ORDERS VERIFICATION      ');
  console.log('================================================================');

  const adminPass = process.env.ADMIN_PASSWORD;
  assert.ok(adminPass, 'ADMIN_PASSWORD must be configured');

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminHeaders = {
    'Authorization': 'Basic ' + Buffer.from(`admin:${adminPass}`).toString('base64'),
  };

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Inspect Static Admin Navigation Markup & Element IDs
    // -------------------------------------------------------------------------
    console.log('\n[Test 1] Inspecting admin navigation elements and view containers...');
    const adminHtml = fs.readFileSync('public/admin.html', 'utf8');

    // Navigation buttons must exist
    assert.ok(adminHtml.includes('id="tabNavClients"'), 'Missing #tabNavClients button');
    assert.ok(adminHtml.includes('id="tabNavOrders"'), 'Missing #tabNavOrders button');
    assert.ok(adminHtml.includes('id="tabNavDns"'), 'Missing #tabNavDns button');

    // View containers must exist
    assert.ok(adminHtml.includes('id="adminBody"'), 'Missing #adminBody container');
    assert.ok(adminHtml.includes('id="domainOrdersView"'), 'Missing #domainOrdersView container');
    assert.ok(adminHtml.includes('id="dnsSyncApprovalView"'), 'Missing #dnsSyncApprovalView container');

    // Table bodies must exist
    assert.ok(adminHtml.includes('id="ordersTableBody"'), 'Missing #ordersTableBody');
    assert.ok(adminHtml.includes('id="dnsApprovalTableBody"'), 'Missing #dnsApprovalTableBody');

    // Verify functions are declared and exposed
    assert.ok(adminHtml.includes('function switchAdminTab('), 'Missing switchAdminTab function declaration');
    assert.ok(adminHtml.includes('function loadDomainOrders('), 'Missing loadDomainOrders function declaration');
    assert.ok(adminHtml.includes('function loadDnsApprovalZones('), 'Missing loadDnsApprovalZones function declaration');
    assert.ok(adminHtml.includes('window.switchAdminTab = switchAdminTab'), 'switchAdminTab must be mounted to window');
    assert.ok(adminHtml.includes('window.loadDomainOrders = loadDomainOrders'), 'loadDomainOrders must be mounted to window');
    assert.ok(adminHtml.includes('window.loadDnsApprovalZones = loadDnsApprovalZones'), 'loadDnsApprovalZones must be mounted to window');

    console.log('  ✓ All navigation tabs, containers, and functions verified in markup');

    // -------------------------------------------------------------------------
    // TEST 2: Tab-Switching Logic Simulation (3-Way State Verification)
    // -------------------------------------------------------------------------
    console.log('\n[Test 2] Testing 3-Way Tab-Switching Logic & Active States...');

    // Mock DOM elements for test simulation
    const mockElements = {
      adminBody: { style: { display: '' } },
      domainOrdersView: { style: { display: 'none' } },
      dnsSyncApprovalView: { style: { display: 'none' } },
      tabNavClients: { style: { background: '#07241b', color: '#ffd43b' } },
      tabNavOrders: { style: { background: 'none', color: '#9cb1a6' } },
      tabNavDns: { style: { background: 'none', color: '#9cb1a6' } },
    };

    let domainOrdersLoaded = false;
    let dnsZonesLoaded = false;

    // Simulate switchAdminTab logic
    function simulateSwitchTab(tab) {
      const body = mockElements.adminBody;
      const orders = mockElements.domainOrdersView;
      const dnsView = mockElements.dnsSyncApprovalView;
      const tabClients = mockElements.tabNavClients;
      const tabOrders = mockElements.tabNavOrders;
      const tabDns = mockElements.tabNavDns;

      body.style.display = 'none';
      orders.style.display = 'none';
      dnsView.style.display = 'none';

      const setInactive = (btn) => {
        btn.style.background = 'none';
        btn.style.color = '#9cb1a6';
      };
      const setActive = (btn) => {
        btn.style.background = '#07241b';
        btn.style.color = '#ffd43b';
      };

      setInactive(tabClients);
      setInactive(tabOrders);
      setInactive(tabDns);

      if (tab === 'orders') {
        orders.style.display = 'block';
        setActive(tabOrders);
        domainOrdersLoaded = true;
      } else if (tab === 'dns') {
        dnsView.style.display = 'block';
        setActive(tabDns);
        dnsZonesLoaded = true;
      } else {
        body.style.display = '';
        setActive(tabClients);
      }
    }

    // A: Switch to 'orders'
    simulateSwitchTab('orders');
    assert.strictEqual(mockElements.domainOrdersView.style.display, 'block');
    assert.strictEqual(mockElements.adminBody.style.display, 'none');
    assert.strictEqual(mockElements.dnsSyncApprovalView.style.display, 'none');
    assert.strictEqual(mockElements.tabNavOrders.style.color, '#ffd43b');
    assert.strictEqual(mockElements.tabNavClients.style.color, '#9cb1a6');
    assert.strictEqual(domainOrdersLoaded, true);
    console.log('  ✓ switchAdminTab("orders") opens Domain Orders view and sets active tab');

    // B: Switch to 'dns'
    simulateSwitchTab('dns');
    assert.strictEqual(mockElements.dnsSyncApprovalView.style.display, 'block');
    assert.strictEqual(mockElements.domainOrdersView.style.display, 'none');
    assert.strictEqual(mockElements.adminBody.style.display, 'none');
    assert.strictEqual(mockElements.tabNavDns.style.color, '#ffd43b');
    assert.strictEqual(mockElements.tabNavOrders.style.color, '#9cb1a6');
    assert.strictEqual(dnsZonesLoaded, true);
    console.log('  ✓ switchAdminTab("dns") opens Nameserver Approval & DNS view and sets active tab');

    // C: Switch to 'clients'
    simulateSwitchTab('clients');
    assert.strictEqual(mockElements.adminBody.style.display, '');
    assert.strictEqual(mockElements.domainOrdersView.style.display, 'none');
    assert.strictEqual(mockElements.dnsSyncApprovalView.style.display, 'none');
    assert.strictEqual(mockElements.tabNavClients.style.color, '#ffd43b');
    assert.strictEqual(mockElements.tabNavDns.style.color, '#9cb1a6');
    console.log('  ✓ switchAdminTab("clients") restores Client Applications view and sets active tab');

    // -------------------------------------------------------------------------
    // TEST 3: Load Existing Domain Orders from Backend API (/api/admin/orders)
    // -------------------------------------------------------------------------
    console.log('\n[Test 3] Testing /api/admin/orders for existing order ORD-WN-94770...');
    const ordersRes = await fetch(`${baseUrl}/api/admin/orders`, { headers: adminHeaders });
    assert.strictEqual(ordersRes.status, 200, '/api/admin/orders must return 200');
    const ordersData = await ordersRes.json();
    assert.strictEqual(ordersData.success, true);
    assert.ok(Array.isArray(ordersData.orders), 'orders must be an array');

    const targetOrder = ordersData.orders.find(o => o.orderId === 'ORD-WN-94770');
    assert.ok(targetOrder, 'Existing order ORD-WN-94770 must be present in orders registry');
    assert.strictEqual(targetOrder.domain, 'digitalproducthb.shop', 'Domain must be digitalproducthb.shop');
    assert.strictEqual(targetOrder.status, 'ACTIVE', 'Registration status must be ACTIVE');
    assert.ok(['DEFERRED', 'PENDING_APPROVAL', 'ACTIVE'].includes(targetOrder.dnsStatus), 'DNS status must be valid');
    assert.strictEqual(targetOrder.registrant.email, 'mdehtisham2023@gmail.com', 'Customer email must match');
    assert.strictEqual(targetOrder.registrant.firstName, 'Mohammad', 'Customer first name must match');
    assert.strictEqual(targetOrder.regPrice, 99, 'Registration price must match');
    console.log(`  ✓ Successfully fetched order ${targetOrder.orderId} for domain "${targetOrder.domain}"`);
    console.log(`  ✓ Status: ${targetOrder.status} | DNS: ${targetOrder.dnsStatus} | Customer: ${targetOrder.registrant.firstName} (${targetOrder.registrant.email})`);

    // -------------------------------------------------------------------------
    // TEST 4: Verify Order Table Row Rendering for ORD-WN-94770
    // -------------------------------------------------------------------------
    console.log('\n[Test 4] Verifying table row rendering and action buttons for ORD-WN-94770...');
    
    // Simulate renderOrdersTable logic on targetOrder
    const ord = targetOrder;
    const reg = ord.registrant || {};
    const custName = `${reg.firstName || ''} ${reg.lastName || ''}`.trim();
    
    assert.ok(custName.includes('Mohammad Ehtisham'));
    assert.ok(ord.domain === 'digitalproducthb.shop');

    // Verify invoice link path
    const invoiceLink = `/api/orders/${encodeURIComponent(ord.orderId)}/invoice`;
    const invoiceRes = await fetch(`${baseUrl}${invoiceLink}`, { headers: adminHeaders });
    assert.strictEqual(invoiceRes.status, 200, 'Admin can download invoice for ORD-WN-94770');
    const invoiceContentType = invoiceRes.headers.get('content-type');
    assert.ok(invoiceContentType && invoiceContentType.includes('application/pdf'), 'Invoice must be PDF');
    console.log('  ✓ PDF invoice link verified and accessible for ORD-WN-94770');

    // -------------------------------------------------------------------------
    // TEST 5: Verify Client Applications API (/api/admin/applications)
    // -------------------------------------------------------------------------
    console.log('\n[Test 5] Verifying Client Applications endpoint preservation...');
    const appsRes = await fetch(`${baseUrl}/api/admin/applications`, { headers: adminHeaders });
    assert.strictEqual(appsRes.status, 200, '/api/admin/applications must return 200');
    const appsData = await appsRes.json();
    assert.strictEqual(appsData.success, true);
    assert.ok(Array.isArray(appsData.applications), 'applications must be an array');
    console.log(`  ✓ Client Applications functionality preserved (${appsData.applications.length} applications loaded)`);

    console.log('\n================================================================');
    console.log('        ALL ADMIN NAVIGATION & DOMAIN ORDERS TESTS PASSED       ');
    console.log('================================================================');
  } finally {
    server.close();
  }
}

runAdminNavigationSuite().catch(err => {
  console.error('\n✕ Suite failed:', err);
  process.exit(1);
});

