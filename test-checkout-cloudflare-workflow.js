const assert = require('assert');
const express = require('express');
const http = require('http');

// Target services and routers
const ordersRouter = require('./routes/orders');
const orderStore = require('./services/orderStore');
const dnsStore = require('./services/dnsStore');
const hostyIndiaService = require('./services/hostyindia');
const cloudflareService = require('./services/cloudflare');
const nameserverSync = require('./services/nameserverSync');

// Save original methods
const origCheckAvail = hostyIndiaService.checkDomainAvailability;
const origGetBalance = hostyIndiaService.getBalance;
const origRegisterDomain = hostyIndiaService.registerDomain;
const origSaveNameservers = hostyIndiaService.saveNameservers;
const origGetNameservers = hostyIndiaService.getNameservers;
const origCreateZone = cloudflareService.createZone;
const origGetZoneDetails = cloudflareService.getZoneDetails;
const origSubmitNameservers = nameserverSync.submitNameservers;

// Setup test Express app
const app = express();
app.use(express.json());
app.use('/api/orders', ordersRouter);

let server;
let baseUrl;

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}/api/orders`;
      resolve();
    });
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (server) {
      server.close(resolve);
    } else {
      resolve();
    }
  });
}

const sampleRegistrant = {
  firstName: 'Rajesh',
  lastName: 'Sharma',
  email: 'rajesh.sharma@example.in',
  phone: '+91.9876543210',
  address1: '404 Silicon Enclave',
  city: 'Bengaluru',
  state: 'Karnataka',
  postalCode: '560001',
  country: 'IN',
  orgName: 'Silicon Techworks',
};

async function runUpdatedCheckoutWorkflowTests() {
  console.log('================================================================');
  console.log('   WEBNAVI CORRECTED CHECKOUT & DNS ARCHITECTURE TEST SUITE');
  console.log('================================================================\n');

  await startServer();
  let passed = 0;
  const total = 9;
  const runNonce = Date.now();

  try {
    // -------------------------------------------------------------------------
    // SCENARIO A: Registration succeeds, Cloudflare zone succeeds, NS submission succeeds
    // -------------------------------------------------------------------------
    console.log('[Scenario A] Testing Registration -> Cloudflare Zone -> NS Submission (Full Happy Path)...');
    const domainA = `scenario-a-${runNonce}.in`;
    let initialNsUsedAtRegistration = null;
    let initialPayloadAtRegistration = null;
    const executionOrder = [];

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
      balance: 10000.00,
      currency: 'INR',
    });

    hostyIndiaService.registerDomain = async (payload) => {
      executionOrder.push('registerDomain');
      initialNsUsedAtRegistration = payload.nameservers;
      initialPayloadAtRegistration = payload;
      return {
        success: true,
        domain: payload.domain,
        domain_id: 88412,
        order_id: 33104,
        status: 'Active',
      };
    };

    cloudflareService.createZone = async (d) => {
      executionOrder.push('createZone');
      return {
        success: true,
        zoneId: 'cf-zone-scenario-a',
        name: d,
        status: 'pending',
        nameServers: ['chloe.ns.cloudflare.com', 'dave.ns.cloudflare.com'],
      };
    };

    nameserverSync.submitNameservers = async () => {
      executionOrder.push('submitNameservers');
      return {
        success: true,
        approvalStatus: 'PENDING_APPROVAL',
        customerFacing: {
          label: 'Awaiting registrar approval',
          badge: 'AWAITING_APPROVAL',
          isDnsActive: false,
        },
      };
    };

    const resA = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainA,
        years: 1,
        registrant: sampleRegistrant,
        customerId: 'cust-sc-a',
        ticketId: 'WN-SC-A',
        confirmedAccuracy: true,
      }),
    });

    const dataA = await resA.json();
    assert.strictEqual(resA.status, 200, `Expected 200, got ${resA.status}: ${dataA.error}`);
    assert.strictEqual(dataA.status, 'ACTIVE');
    assert.strictEqual(dataA.zoneId, 'cf-zone-scenario-a');
    assert.deepStrictEqual(dataA.nameservers, ['chloe.ns.cloudflare.com', 'dave.ns.cloudflare.com']);
    assert.strictEqual(dataA.dnsConfigured, true);
    assert.strictEqual(dataA.customerFacing.isDnsActive, false); // Honest: not active until verified

    // Check that initial registration contains NO nameservers (HostyIndia assigns default nameservers)
    assert.ok(!initialNsUsedAtRegistration || initialNsUsedAtRegistration.length === 0, 'Initial registration must NOT pass nameservers!');
    assert.strictEqual(initialPayloadAtRegistration.ns1, undefined, 'Initial registration payload must NOT have ns1!');
    assert.strictEqual(initialPayloadAtRegistration.ns2, undefined, 'Initial registration payload must NOT have ns2!');
    assert.strictEqual(initialPayloadAtRegistration.ns3, undefined, 'Initial registration payload must NOT have ns3!');

    // Check order of execution: registerDomain FIRST, then createZone, then submitNameservers
    assert.deepStrictEqual(executionOrder, ['registerDomain', 'createZone', 'submitNameservers'], 'Cloudflare and nameserver submission must happen ONLY AFTER registration succeeds!');

    console.log('  ✓ Initial registration submitted with NO ns1-ns5 fields (HostyIndia auto-assigns defaults)');
    console.log('  ✓ Cloudflare zone created ONLY after registration succeeds (avoiding error 1049)');
    console.log('  ✓ Nameserver change submitted to HostyIndia save_nameservers API post-registration');
    console.log('  ✓ Customer status honest: isDnsActive=false while pending approval');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO B: Registration succeeds but Cloudflare zone creation fails
    // -------------------------------------------------------------------------
    console.log('\n[Scenario B] Testing Registration Succeeds but Cloudflare Zone Creation Fails...');
    const domainB = `scenario-b-${runNonce}.com`;
    let regCalledInScenarioB = false;

    hostyIndiaService.registerDomain = async (payload) => {
      regCalledInScenarioB = true;
      return {
        success: true,
        domain: payload.domain,
        domain_id: 88413,
        status: 'Active',
      };
    };

    // Cloudflare zone creation throws an error (e.g. rate limit, temporary upstream error)
    cloudflareService.createZone = async () => {
      const err = new Error('Cloudflare API rate limit exceeded');
      err.statusCode = 429;
      throw err;
    };

    const resB = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainB,
        years: 1,
        registrant: sampleRegistrant,
        confirmedAccuracy: true,
      }),
    });

    const dataB = await resB.json();
    assert.strictEqual(resB.status, 200, 'Checkout must succeed 200 since domain was registered');
    assert.strictEqual(dataB.status, 'ACTIVE');
    assert.strictEqual(dataB.dnsConfigured, false);
    assert.strictEqual(dataB.dnsApprovalStatus, 'FAILED');
    assert.ok(dataB.retryDnsUrl, 'Must provide retry URL for deferred DNS setup');

    // CRITICAL ARCHITECTURE RULE VERIFICATION:
    // Registration MUST NOT be marked FAILED!
    const orderB = orderStore.getOrderById(dataB.orderId);
    assert.ok(orderB, 'Order must exist in SQLite store');
    assert.strictEqual(orderB.status, 'ACTIVE', 'Order MUST remain ACTIVE in SQLite store!');
    assert.strictEqual(orderB.registrarRef, 'HI-DOM-88413', 'Registrar reference must be preserved!');

    console.log('  ✓ Registration confirmed ACTIVE despite Cloudflare failure');
    console.log('  ✓ Order is NOT marked FAILED (safeguard verified: never roll back paid domain)');
    console.log('  ✓ DNS status tracked separately as deferred/failed');
    console.log('  ✓ Retry URL provided for DNS setup retry');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO C: Registration succeeds but HostyIndia NS submission is pending
    // -------------------------------------------------------------------------
    console.log('\n[Scenario C] Testing Registration Succeeds & NS Submission Pending HostyIndia Approval...');
    const domainC = `scenario-c-${runNonce}.in`;

    hostyIndiaService.registerDomain = async (payload) => ({
      success: true,
      domain: payload.domain,
      domain_id: 88414,
      status: 'Active',
    });

    cloudflareService.createZone = async (d) => ({
      success: true,
      zoneId: 'cf-zone-scenario-c',
      name: d,
      status: 'pending',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
    });

    // Mock real HostyIndia save_nameservers behavior (pending admin approval)
    nameserverSync.submitNameservers = async () => ({
      success: true,
      approvalStatus: 'PENDING_APPROVAL',
      customerFacing: {
        label: 'Awaiting registrar approval',
        badge: 'AWAITING_APPROVAL',
        badgeColor: '#ff8a24',
        isDnsActive: false,
      },
    });

    const resC = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainC,
        years: 1,
        registrant: sampleRegistrant,
        confirmedAccuracy: true,
      }),
    });

    const dataC = await resC.json();
    assert.strictEqual(resC.status, 200);
    assert.strictEqual(dataC.status, 'ACTIVE');
    assert.strictEqual(dataC.nameserverApprovalStatus, 'PENDING_APPROVAL');
    assert.strictEqual(dataC.customerFacing.label, 'Awaiting registrar approval');
    assert.strictEqual(dataC.customerFacing.isDnsActive, false);

    console.log('  ✓ Domain registered and active');
    console.log('  ✓ Nameserver change correctly flagged as PENDING_APPROVAL');
    console.log('  ✓ Customer portal reflects "Awaiting registrar approval"');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO D: Registration succeeds but DNS activation is delayed
    // -------------------------------------------------------------------------
    console.log('\n[Scenario D] Testing Registration Active but DNS Global Activation Delayed...');
    const domainD = `scenario-d-${runNonce}.com`;

    // Zone where registrar approved nameservers, but Cloudflare zone is still pending root propagation
    const zoneD = dnsStore.upsertZone({
      domain: domainD,
      zoneId: 'cf-zone-delayed-d',
      status: 'pending', // Cloudflare status still pending!
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      registrarNameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'], // Registrar updated
      approvalStatus: 'APPROVED', // Registrar approved
    });

    const customerStateD = nameserverSync.getCustomerFacingState(zoneD);
    assert.strictEqual(customerStateD.label, 'DNS activation pending');
    assert.strictEqual(customerStateD.isDnsActive, false, 'DNS must NOT be claimed active while zone is pending propagation!');

    // Now simulate Cloudflare edge verifying root NS delegation -> zone transitions to 'active'
    zoneD.status = 'active';
    const customerStateDActive = nameserverSync.getCustomerFacingState(zoneD);
    assert.strictEqual(customerStateDActive.label, 'DNS active');
    assert.strictEqual(customerStateDActive.isDnsActive, true);

    console.log('  ✓ Decoupled registrar approval (APPROVED) from Cloudflare authoritative activation (ACTIVE)');
    console.log('  ✓ Customer label "DNS activation pending" (isDnsActive: false) during global propagation');
    console.log('  ✓ Only transitions to "DNS active" (isDnsActive: true) after Cloudflare confirms zone activation');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO E: Registration times out and reconciliation is required
    // -------------------------------------------------------------------------
    console.log('\n[Scenario E] Testing Registration Gateway Timeout & Safe Reconciliation...');
    const domainE = `scenario-e-${runNonce}.com`;
    let timeoutCallCount = 0;

    hostyIndiaService.registerDomain = async () => {
      timeoutCallCount++;
      const timeoutErr = new Error('Gateway timed out after 20s');
      timeoutErr.statusCode = 504;
      timeoutErr.code = 'GATEWAY_TIMEOUT';
      throw timeoutErr;
    };

    const resE = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainE,
        years: 1,
        registrant: sampleRegistrant,
        confirmedAccuracy: true,
      }),
    });

    const dataE = await resE.json();
    assert.strictEqual(resE.status, 504);
    assert.strictEqual(dataE.status, 'UNKNOWN');
    assert.strictEqual(timeoutCallCount, 1, 'Must NOT blindly retry registration on timeout');
    assert.ok(dataE.recoveryUrl);

    // Verify subsequent checkout attempt is BLOCKED until reconciled
    const resE2 = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainE,
        years: 1,
        registrant: sampleRegistrant,
        confirmedAccuracy: true,
      }),
    });
    const dataE2 = await resE2.json();
    assert.strictEqual(resE2.status, 409);
    assert.strictEqual(dataE2.code, 'RECONCILIATION_REQUIRED');

    // Now execute safe reconciliation
    hostyIndiaService.checkDomainAvailability = async () => ({
      success: true,
      is_available: false, // Confirmed registered by HostyIndia before timeout
      availability_status: 'registered',
    });

    cloudflareService.createZone = async (d) => ({
      success: true,
      zoneId: 'cf-zone-rec-e',
      name: d,
      status: 'pending',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
    });

    let regCalledDuringRecovery = false;
    hostyIndiaService.registerDomain = async () => {
      regCalledDuringRecovery = true;
      return { success: true };
    };

    const resERec = await fetch(`${baseUrl}/${dataE.orderId}/recover`, { method: 'POST' });
    const dataERec = await resERec.json();
    assert.strictEqual(resERec.status, 200);
    assert.strictEqual(dataERec.order.status, 'ACTIVE');
    assert.strictEqual(regCalledDuringRecovery, false, 'Recovery must NEVER call registerDomain or double-charge!');

    console.log('  ✓ Gateway timeout handled with HTTP 504 and status UNKNOWN');
    console.log('  ✓ Re-checkout blocked with 409 RECONCILIATION_REQUIRED to prevent double registration');
    console.log('  ✓ Reconciliation safely restored order to ACTIVE without calling registerDomain again');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO F: Cloudflare retry does not register the domain again
    // -------------------------------------------------------------------------
    console.log('\n[Scenario F] Testing Cloudflare Retry Does Not Register Domain Again...');
    // We reuse orderB from Scenario B which is ACTIVE with unconfigured Cloudflare DNS
    let registerDomainCalledOnRetry = false;
    hostyIndiaService.registerDomain = async () => {
      registerDomainCalledOnRetry = true;
      return { success: true };
    };

    // Cloudflare now succeeds on retry
    cloudflareService.createZone = async (d) => ({
      success: true,
      zoneId: 'cf-zone-retry-success',
      name: d,
      status: 'pending',
      nameServers: ['chloe.ns.cloudflare.com', 'dave.ns.cloudflare.com'],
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

    const resF = await fetch(`${baseUrl}/${orderB.orderId}/setup-dns`, {
      method: 'POST',
    });

    const dataF = await resF.json();
    assert.strictEqual(resF.status, 200);
    assert.strictEqual(dataF.success, true);
    assert.strictEqual(dataF.zoneId, 'cf-zone-retry-success');
    assert.strictEqual(dataF.dnsConfigured, true);
    assert.strictEqual(registerDomainCalledOnRetry, false, 'CRITICAL: Retry MUST NOT call registerDomain or spend wallet funds!');

    // Check store updated
    const updatedOrderB = orderStore.getOrderById(orderB.orderId);
    assert.strictEqual(updatedOrderB.status, 'ACTIVE');
    assert.strictEqual(updatedOrderB.zoneId, 'cf-zone-retry-success');

    console.log('  ✓ POST /api/orders/:orderId/setup-dns completed Cloudflare zone provisioning');
    console.log('  ✓ Nameservers submitted to HostyIndia save_nameservers API');
    console.log('  ✓ CRITICAL SAFEGUARD VERIFIED: Zero calls to registerDomain; zero funds deducted');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO G: Duplicate checkout prevention
    // -------------------------------------------------------------------------
    console.log('\n[Scenario G] Testing Duplicate Checkout Prevention...');
    // domainA is already ACTIVE from Scenario A
    const resG = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainA,
        years: 1,
        registrant: sampleRegistrant,
        confirmedAccuracy: true,
      }),
    });

    const dataG = await resG.json();
    assert.strictEqual(resG.status, 409);
    assert.strictEqual(dataG.code, 'DUPLICATE_REGISTRATION');

    console.log('  ✓ Duplicate checkout for active domain blocked with HTTP 409 DUPLICATE_REGISTRATION');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO H: Persistence across server restart
    // -------------------------------------------------------------------------
    console.log('\n[Scenario H] Testing Persistence Across Server/Service Restart in SQLite...');
    const restartDomain = `scenario-h-${runNonce}.com`;

    const persistentOrder = orderStore.createOrder({
      domain: restartDomain,
      registrant: sampleRegistrant,
      totalAmount: 849.00,
      nameservers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      zoneId: 'cf-zone-restart-h',
    });
    orderStore.updateOrder(persistentOrder.orderId, {
      status: 'ACTIVE',
      registrarRef: 'HI-DOM-RESTART-H-CONFIRMED',
    });
    dnsStore.upsertZone({
      domain: restartDomain,
      zoneId: 'cf-zone-restart-h',
      orderId: persistentOrder.orderId,
      customerId: persistentOrder.customerId,
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      approvalStatus: 'PENDING_APPROVAL',
    });

    // Spawn completely fresh instances of OrderStore and DnsStore reading directly from SQLite
    const { OrderStore } = require('./services/orderStore');
    const { DnsStore } = require('./services/dnsStore');
    const freshOrderStore = new OrderStore();
    const freshDnsStore = new DnsStore();

    const reloadedOrder = freshOrderStore.getOrderById(persistentOrder.orderId);
    assert.ok(reloadedOrder, 'Order must survive restart');
    assert.strictEqual(reloadedOrder.domain, restartDomain);
    assert.strictEqual(reloadedOrder.status, 'ACTIVE');
    assert.strictEqual(reloadedOrder.registrarRef, 'HI-DOM-RESTART-H-CONFIRMED');
    assert.strictEqual(reloadedOrder.zoneId, 'cf-zone-restart-h');
    assert.deepStrictEqual(reloadedOrder.nameservers, ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com']);

    const reloadedZone = freshDnsStore.getZoneByDomain(restartDomain);
    assert.ok(reloadedZone, 'DNS Zone must survive restart');
    assert.strictEqual(reloadedZone.zoneId, 'cf-zone-restart-h');
    assert.strictEqual(reloadedZone.approvalStatus, 'PENDING_APPROVAL');

    console.log('  ✓ Orders and registration references survive server restart');
    console.log('  ✓ DNS zones, approval statuses, and nameservers survive server restart');
    console.log('  ✓ Zero data loss from SQLite storage layer');
    passed++;

    // -------------------------------------------------------------------------
    // SCENARIO I: Failed registration never triggers Cloudflare provisioning
    // -------------------------------------------------------------------------
    console.log('\n[Scenario I] Testing Failed Registration Never Triggers Cloudflare Provisioning...');
    const domainI = `scenario-i-${runNonce}.org`;
    let cfCalledInScenarioI = false;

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
      balance: 10000.00,
      currency: 'INR',
    });

    hostyIndiaService.registerDomain = async () => {
      const err = new Error('Registrar rejected registration: Insufficient wallet balance');
      err.statusCode = 402;
      err.code = 'INSUFFICIENT_FUNDS';
      throw err;
    };

    cloudflareService.createZone = async () => {
      cfCalledInScenarioI = true;
      return { success: true };
    };

    const resI = await fetch(`${baseUrl}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: domainI,
        years: 1,
        registrant: sampleRegistrant,
        confirmedAccuracy: true,
      }),
    });

    const dataI = await resI.json();
    assert.strictEqual(resI.status, 402);
    assert.strictEqual(dataI.status, 'FAILED');
    assert.strictEqual(cfCalledInScenarioI, false, 'CRITICAL: Failed registration MUST NEVER trigger Cloudflare provisioning!');

    const orderI = orderStore.getOrderById(dataI.orderId);
    assert.ok(orderI);
    assert.strictEqual(orderI.status, 'FAILED');
    assert.strictEqual(orderI.zoneId, null);

    console.log('  ✓ Registration failure handled properly (HTTP 402, status FAILED)');
    console.log('  ✓ CRITICAL SAFEGUARD VERIFIED: Cloudflare zone provisioning was NEVER called');
    console.log('  ✓ Order marked FAILED in SQLite store with zoneId=null');
    passed++;

  } finally {
    // Restore original methods
    hostyIndiaService.checkDomainAvailability = origCheckAvail;
    hostyIndiaService.getBalance = origGetBalance;
    hostyIndiaService.registerDomain = origRegisterDomain;
    hostyIndiaService.saveNameservers = origSaveNameservers;
    hostyIndiaService.getNameservers = origGetNameservers;
    cloudflareService.createZone = origCreateZone;
    cloudflareService.getZoneDetails = origGetZoneDetails;
    nameserverSync.submitNameservers = origSubmitNameservers;

    await stopServer();
  }

  console.log('\n================================================================');
  console.log(`                 SUMMARY: ${passed} / ${total} SCENARIOS PASSED`);
  console.log('================================================================');

  if (passed !== total) {
    process.exit(1);
  }
}

runUpdatedCheckoutWorkflowTests().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
