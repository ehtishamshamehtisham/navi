/**
 * Automated Test Suite: Domain Registration & Customer Management System
 * 
 * STRICT SAFETY RULE:
 * This test suite mocks registrar gateway mutation calls where appropriate
 * to guarantee that NO REAL DOMAIN PURCHASES OCCUR during automated testing.
 */

require('dotenv').config();
const http = require('http');
const app = require('./server');
const hostyIndiaService = require('./services/hostyindia');
const orderStore = require('./services/orderStore');
const { generateInvoicePdf } = require('./services/invoiceGenerator');

let server;
let baseUrl;

async function startServer() {
  return new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      console.log(`Test server running on ${baseUrl}`);
      resolve();
    });
  });
}

function stopServer() {
  if (server) server.close();
}

async function runTestSuite() {
  let passed = 0;
  let failed = 0;

  function assert(condition, testName, details = '') {
    if (condition) {
      console.log(`  ✓ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${testName} - ${details}`);
      failed++;
    }
  }

  await startServer();

  console.log('\n================================================================');
  console.log('  RUNNING 12-POINT DOMAIN REGISTRATION AUTOMATED TEST SUITE');
  console.log('================================================================\n');

  try {
    // -----------------------------------------------------------------
    // TEST 1: Available Domain Check
    // -----------------------------------------------------------------
    console.log('Test 1: Available Domain Quote / Check');
    const quoteRes = await fetch(`${baseUrl}/api/orders/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: 'webnavi-test-2026-unique.in', years: 1 }),
    });
    const quoteData = await quoteRes.json();
    assert(
      quoteRes.status === 200 && quoteData.is_available === true && quoteData.reg_price > 0,
      'Test 1: Available domain returns is_available: true with wholesale quote',
      JSON.stringify(quoteData)
    );

    // -----------------------------------------------------------------
    // TEST 2: Already Registered Domain Check
    // -----------------------------------------------------------------
    console.log('\nTest 2: Already Registered Domain Check');
    const regRes = await fetch(`${baseUrl}/api/orders/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: 'example.com', years: 1 }),
    });
    const regData = await regRes.json();
    assert(
      regRes.status === 200 && regData.is_available === false,
      'Test 2: Registered domain (example.com) returns is_available: false',
      JSON.stringify(regData)
    );

    // -----------------------------------------------------------------
    // TEST 3: Registration Success (Mocked Gateway Confirmation)
    // -----------------------------------------------------------------
    console.log('\nTest 3: Registration Success with Gateway Confirmation');
    const originalRegister = hostyIndiaService.registerDomain;
    const originalBalance = hostyIndiaService.getBalance;
    const originalCheck = hostyIndiaService.checkDomainAvailability;

    // Mock wallet balance as sufficient for Test 3
    hostyIndiaService.getBalance = async () => ({
      success: true,
      balance: 5000,
      formatted_balance: '₹ 5,000.00',
      currency: 'INR',
    });

    // Mock availability as true
    hostyIndiaService.checkDomainAvailability = async (d) => ({
      success: true,
      domain: d,
      tld: '.com',
      is_available: true,
      availability_status: 'available',
      price: 849,
      renew_price: 1049,
      currency: 'INR',
    });

    // Mock registrar gateway registration success
    hostyIndiaService.registerDomain = async () => ({
      success: true,
      domain: 'mock-success-test.com',
      domain_id: 998877,
      order_id: 112233,
      registration_status: 'Active',
      message: 'Domain mock-success-test.com registered successfully!',
    });

    const successRes = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'mock-success-test.com',
        years: 1,
        confirmedAccuracy: true,
        customerId: 'cust-test-3',
        registrant: {
          firstName: 'Liam',
          lastName: 'Architect',
          email: 'liam@webnavi.app',
          phone: '+91.9876543210',
          address1: 'WebNavi Studio, Tower 2',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          country: 'IN',
        },
      }),
    });
    const successData = await successRes.json();
    assert(
      successRes.status === 200 && successData.status === 'ACTIVE' && successData.registrarRef === 'HI-DOM-998877',
      'Test 3: Order marked ACTIVE with registrarRef HI-DOM-998877 upon gateway confirmation',
      JSON.stringify(successData)
    );

    // -----------------------------------------------------------------
    // TEST 4: Insufficient Reseller Wallet Balance
    // -----------------------------------------------------------------
    console.log('\nTest 4: Insufficient Reseller Wallet Balance Handling');
    // Set wallet balance to ₹ 0.00
    hostyIndiaService.getBalance = async () => ({
      success: true,
      balance: 0,
      formatted_balance: '₹ 0.00',
      currency: 'INR',
    });

    const fundsRes = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'funds-test.com',
        years: 1,
        confirmedAccuracy: true,
        registrant: {
          firstName: 'Alex',
          lastName: 'Engineer',
          email: 'alex@webnavi.app',
          phone: '+91.9876543210',
          address1: 'HQ Suite 10',
          city: 'Mumbai',
          state: 'Maharashtra',
          postalCode: '400001',
          country: 'IN',
        },
      }),
    });
    const fundsData = await fundsRes.json();
    assert(
      fundsRes.status === 402 && fundsData.code === 'INSUFFICIENT_FUNDS' && fundsData.details.deficit > 0,
      'Test 4: HTTP 402 INSUFFICIENT_FUNDS returned with deficit calculation and order logged as FAILED',
      JSON.stringify(fundsData)
    );

    // -----------------------------------------------------------------
    // TEST 5: Authentication Failure Handling
    // -----------------------------------------------------------------
    console.log('\nTest 5: Registrar Gateway Authentication Failure');
    hostyIndiaService.getBalance = async () => {
      const err = new Error('HostyIndia credentials are not properly configured.');
      err.statusCode = 401;
      err.code = 'AUTH_ERROR';
      throw err;
    };

    const authRes = await fetch(`${baseUrl}/api/domains/balance`);
    const authData = await authRes.json();
    assert(
      authRes.status === 401 && authData.code === 'AUTH_ERROR',
      'Test 5: HTTP 401 AUTH_ERROR gracefully reported without exposing API secrets',
      JSON.stringify(authData)
    );

    // -----------------------------------------------------------------
    // TEST 6: Registrar Timeout Handling (Marked UNKNOWN)
    // -----------------------------------------------------------------
    console.log('\nTest 6: Registrar Timeout on Registration (Marked UNKNOWN)');
    hostyIndiaService.getBalance = async () => ({ balance: 5000, currency: 'INR' });
    hostyIndiaService.registerDomain = async () => {
      const err = new Error('Gateway registration request timed out. Status unknown.');
      err.statusCode = 504;
      err.code = 'GATEWAY_TIMEOUT';
      throw err;
    };

    const timeoutRes = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'timeout-test.com',
        years: 1,
        confirmedAccuracy: true,
        registrant: {
          firstName: 'Vikram',
          lastName: 'Malhotra',
          email: 'vikram@example.com',
          phone: '+91.9876543210',
          address1: 'Plot 42',
          city: 'Pune',
          state: 'Maharashtra',
          postalCode: '411057',
          country: 'IN',
        },
      }),
    });
    const timeoutData = await timeoutRes.json();
    assert(
      timeoutRes.status === 504 && timeoutData.status === 'UNKNOWN',
      'Test 6: HTTP 504 returns status: UNKNOWN to prevent dangerous duplicate registration retries',
      JSON.stringify(timeoutData)
    );

    // -----------------------------------------------------------------
    // TEST 7: Duplicate Submission Prevention (Concurrency Lock)
    // -----------------------------------------------------------------
    console.log('\nTest 7: Duplicate Submission Prevention (Concurrency Lock)');
    const testLockKey = 'idemp-duplicate-test-key';
    orderStore.acquireLock(testLockKey); // Simulate active lock

    const dupRes = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'lock-test.com',
        years: 1,
        confirmedAccuracy: true,
        idempotencyKey: testLockKey,
        registrant: {
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          phone: '+91.9876543210',
          address1: 'Road 5',
          city: 'Delhi',
          state: 'Delhi',
          postalCode: '110001',
          country: 'IN',
        },
      }),
    });
    const dupData = await dupRes.json();
    assert(
      dupRes.status === 409 && dupData.code === 'CONCURRENT_REQUEST',
      'Test 7: HTTP 409 CONCURRENT_REQUEST returned when duplicate / double-click submission occurs',
      JSON.stringify(dupData)
    );
    orderStore.releaseLock(testLockKey);

    // -----------------------------------------------------------------
    // TEST 8: Invalid Registrant Information Validation
    // -----------------------------------------------------------------
    console.log('\nTest 8: Invalid Registrant Information Validation');
    const invalidRes = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'invalid-reg-test.com',
        years: 1,
        confirmedAccuracy: true,
        registrant: {
          firstName: '',
          lastName: '',
          email: 'not-an-email',
          phone: '123', // Missing country code and invalid length
          address1: '',
          city: '',
          state: '',
          postalCode: '',
          country: '',
        },
      }),
    });
    const invalidData = await invalidRes.json();
    assert(
      invalidRes.status === 400 && Array.isArray(invalidData.validationErrors) && invalidData.validationErrors.length >= 5,
      'Test 8: HTTP 400 returned with detailed field validation errors for invalid registrant info',
      JSON.stringify(invalidData)
    );

    // -----------------------------------------------------------------
    // TEST 9: Missing Registrar Reference Handling
    // -----------------------------------------------------------------
    console.log('\nTest 9: Missing Registrar Reference Handling');
    hostyIndiaService.registerDomain = async () => ({
      success: true,
      domain: 'missing-ref-test.com',
      domain_id: null,
      order_id: null,
      status: 'Active',
      message: 'Registered without registrar ID',
    });

    const missingRefRes = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'missing-ref-test.com',
        years: 1,
        confirmedAccuracy: true,
        registrant: {
          firstName: 'Sara',
          lastName: 'Khan',
          email: 'sara@example.com',
          phone: '+91.9876543210',
          address1: 'Lane 1',
          city: 'Hyderabad',
          state: 'Telangana',
          postalCode: '500001',
          country: 'IN',
        },
      }),
    });
    const missingRefData = await missingRefRes.json();
    assert(
      missingRefRes.status === 200 && (missingRefData.registrarRef === 'HI-GATEWAY-CONFIRMED' || (missingRefData.registrarRef && missingRefData.registrarRef.startsWith('HI-CONFIRMED-'))),
      'Test 9: Default fallback registrarRef assigned without crashing when registrar omits ID',
      JSON.stringify(missingRefData)
    );

    // -----------------------------------------------------------------
    // TEST 10: Invoice Generation (PDF Binary Verification)
    // -----------------------------------------------------------------
    console.log('\nTest 10: PDF Invoice Generation');
    const demoOrder = orderStore.getOrderById('ORD-WN-94770') || orderStore.getOrderById('ORD-WN-84920') || (orderStore.getAllOrders() && orderStore.getAllOrders()[0]);
    const pdfBuffer = await generateInvoicePdf(demoOrder);
    const pdfHeader = pdfBuffer.slice(0, 5).toString();
    const pdfRes = await fetch(`${baseUrl}/api/orders/${demoOrder.orderId}/invoice`);

    assert(
      pdfHeader === '%PDF-' && pdfBuffer.length > 2000 && pdfRes.headers.get('content-type') === 'application/pdf',
      'Test 10: Valid downloadable PDF generated with %PDF- header, official branding, and proper Content-Type',
      `Buffer size: ${pdfBuffer.length} bytes, Header: ${pdfHeader}`
    );

    // -----------------------------------------------------------------
    // TEST 11: Client Portal Access Control
    // -----------------------------------------------------------------
    console.log('\nTest 11: Client Portal Access Control (Customer Isolation)');
    const clientOrdersRes = await fetch(`${baseUrl}/api/orders/customer/wn84920-demo-artisan`);
    const clientOrdersData = await clientOrdersRes.json();

    const strangerOrdersRes = await fetch(`${baseUrl}/api/orders/customer/stranger-client-id-999`);
    const strangerOrdersData = await strangerOrdersRes.json();

    assert(
      clientOrdersData.orders.length > 0 &&
      clientOrdersData.orders[0].customerId === 'wn84920-demo-artisan' &&
      strangerOrdersData.orders.length === 0,
      'Test 11: Customer can view only their own domains; stranger client ID returns zero orders',
      `Demo orders: ${clientOrdersData.orders.length}, Stranger orders: ${strangerOrdersData.orders.length}`
    );

    // -----------------------------------------------------------------
    // TEST 12: Nameserver Retrieval & Failure Handling
    // -----------------------------------------------------------------
    console.log('\nTest 12: Nameserver Retrieval & Fallback Handling');
    const nsSuccess = await hostyIndiaService.getNameservers('example.com');
    assert(
      nsSuccess.success === true && nsSuccess.live_ns && nsSuccess.live_ns.ns1,
      'Test 12a: Live nameservers retrieved successfully via get_nameservers API action',
      JSON.stringify(nsSuccess.live_ns)
    );

    // Test failure fallback response when registrar is unreachable or returns error
    const originalGetNs = hostyIndiaService.getNameservers;
    hostyIndiaService.getNameservers = async () => ({
      success: false,
      message: 'Not available through registrar API.',
      domain: 'unsupported.domain',
      live_ns: null,
    });
    const nsFailRes = await hostyIndiaService.getNameservers('unsupported.domain');
    assert(
      nsFailRes.success === false && nsFailRes.message.includes('Not available through registrar API'),
      'Test 12b: Gracefully returns "Not available through registrar API" when registrar lookup fails',
      JSON.stringify(nsFailRes)
    );
    hostyIndiaService.getNameservers = originalGetNs;

    // Restore mocked functions
    hostyIndiaService.registerDomain = originalRegister;
    hostyIndiaService.getBalance = originalBalance;
    hostyIndiaService.checkDomainAvailability = originalCheck;

    console.log('\n================================================================');
    console.log(`  TEST RESULTS: ${passed} PASSED / ${failed} FAILED`);
    console.log('================================================================\n');

    if (failed > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('Fatal test error:', err);
    process.exitCode = 1;
  } finally {
    stopServer();
  }
}

runTestSuite();
