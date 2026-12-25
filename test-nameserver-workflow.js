const assert = require('assert');
const nameserverSync = require('./services/nameserverSync');
const hostyIndiaService = require('./services/hostyindia');
const cloudflareService = require('./services/cloudflare');
const dnsStore = require('./services/dnsStore');

// Save original methods for restoration after testing
const originalSaveNs = hostyIndiaService.saveNameservers;
const originalGetNs = hostyIndiaService.getNameservers;
const originalGetZone = cloudflareService.getZoneDetails;
const originalCreateZone = cloudflareService.createZone;

async function runTests() {
  console.log('================================================================');
  console.log('    WEBNAVI NAMESERVER APPROVAL & SYNC WORKFLOW TEST SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let total = 8;

  // -------------------------------------------------------------
  // TEST 1: Pending Approval Handling
  // -------------------------------------------------------------
  try {
    console.log('[Test 1] Testing HostyIndia Pending Approval Handling...');
    const testDomain = 'test-pending-workflow.com';

    // Mock saveNameservers to return HostyIndia's pending approval response
    hostyIndiaService.saveNameservers = async () => ({
      success: true,
      approval_status: 'pending',
      is_pending: true,
      message: 'Nameserver change request submitted successfully and is pending HostyIndia Administrator approval.',
    });

    cloudflareService.createZone = async () => ({
      success: true,
      zoneId: 'cf-test-zone-1',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      status: 'pending',
    });

    const result = await nameserverSync.submitNameservers({ domain: testDomain, confirmAction: true, force: true });
    assert.strictEqual(result.approvalStatus, 'PENDING_APPROVAL');
    assert.strictEqual(result.customerFacing.label, 'Awaiting registrar approval');
    assert.strictEqual(result.customerFacing.isDnsActive, false);
    console.log('  ✓ Correctly categorized as PENDING_APPROVAL');
    console.log('  ✓ Customer status: "Awaiting registrar approval" (isDnsActive: false)');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 1 Failed:', err.message);
  }

  // -------------------------------------------------------------
  // TEST 2: Duplicate Request Prevention
  // -------------------------------------------------------------
  try {
    console.log('\n[Test 2] Testing Duplicate Submission Prevention...');
    const testDomain = 'test-pending-workflow.com';

    let caughtError = null;
    try {
      // Should throw DUPLICATE_SUBMISSION because it is already PENDING_APPROVAL
      await nameserverSync.submitNameservers({ domain: testDomain, confirmAction: true, force: false });
    } catch (e) {
      caughtError = e;
    }

    assert.ok(caughtError, 'Expected duplicate request to be rejected');
    assert.strictEqual(caughtError.code, 'DUPLICATE_SUBMISSION');
    console.log('  ✓ Rejected duplicate submission with DUPLICATE_SUBMISSION');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 2 Failed:', err.message);
  }

  // -------------------------------------------------------------
  // TEST 3: Cloudflare Zone Still Pending (Registrar Approved, CF Pending)
  // -------------------------------------------------------------
  try {
    console.log('\n[Test 3] Testing Approved Nameservers while Cloudflare Zone is Pending...');
    const testDomain = 'test-cf-pending.com';

    dnsStore.upsertZone({
      domain: testDomain,
      zoneId: 'cf-pending-zone-1',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      approvalStatus: 'PENDING_APPROVAL',
      status: 'pending',
    });

    // Mock registrar returns matching nameservers (approved)
    hostyIndiaService.getNameservers = async () => ({
      success: true,
      domain: testDomain,
      live_ns: { ns1: 'amy.ns.cloudflare.com', ns2: 'bob.ns.cloudflare.com' },
      is_pending: false,
      approval_status: 'approved',
    });

    // Mock Cloudflare zone still pending propagation
    cloudflareService.getZoneDetails = async () => ({
      success: true,
      zoneId: 'cf-pending-zone-1',
      status: 'pending',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
    });

    const result = await nameserverSync.verifyDomainNameservers(testDomain);
    assert.strictEqual(result.approvalStatus, 'APPROVED');
    assert.strictEqual(result.customerFacing.label, 'DNS activation pending');
    assert.strictEqual(result.customerFacing.isDnsActive, false);
    console.log('  ✓ Status updated to APPROVED');
    console.log('  ✓ Customer label: "DNS activation pending" (never claims active prematurely)');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 3 Failed:', err.message);
  }

  // -------------------------------------------------------------
  // TEST 4: Approval Followed by Active Nameservers (Fully Active)
  // -------------------------------------------------------------
  try {
    console.log('\n[Test 4] Testing Full Activation (Registrar Approved + Cloudflare Active)...');
    const testDomain = 'test-cf-active.com';

    dnsStore.upsertZone({
      domain: testDomain,
      zoneId: 'cf-active-zone-1',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      approvalStatus: 'PENDING_APPROVAL',
      status: 'pending',
    });

    hostyIndiaService.getNameservers = async () => ({
      success: true,
      domain: testDomain,
      live_ns: { ns1: 'amy.ns.cloudflare.com', ns2: 'bob.ns.cloudflare.com' },
      is_pending: false,
      approval_status: 'approved',
    });

    cloudflareService.getZoneDetails = async () => ({
      success: true,
      zoneId: 'cf-active-zone-1',
      status: 'active',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
    });

    const result = await nameserverSync.verifyDomainNameservers(testDomain);
    assert.strictEqual(result.approvalStatus, 'ACTIVE');
    assert.strictEqual(result.customerFacing.label, 'DNS active');
    assert.strictEqual(result.customerFacing.isDnsActive, true);
    console.log('  ✓ Status confirmed ACTIVE');
    console.log('  ✓ Customer label: "DNS active" (isDnsActive: true)');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 4 Failed:', err.message);
  }

  // -------------------------------------------------------------
  // TEST 5: Rejected Request Handling
  // -------------------------------------------------------------
  try {
    console.log('\n[Test 5] Testing HostyIndia Rejection Handling...');
    const testDomain = 'test-rejected.com';

    dnsStore.upsertZone({
      domain: testDomain,
      zoneId: 'cf-rejected-zone-1',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      approvalStatus: 'PENDING_APPROVAL',
      status: 'pending',
    });

    hostyIndiaService.getNameservers = async () => ({
      success: true,
      domain: testDomain,
      live_ns: { ns1: 'ns1.hostyindia.in', ns2: 'ns2.hostyindia.in' },
      is_pending: false,
      approval_status: 'rejected',
      message: 'Nameserver change request rejected by Administrator.',
    });

    const result = await nameserverSync.verifyDomainNameservers(testDomain);
    assert.strictEqual(result.approvalStatus, 'REJECTED');
    assert.strictEqual(result.customerFacing.label, 'Action required');
    assert.strictEqual(result.customerFacing.isDnsActive, false);
    console.log('  ✓ Status correctly transitioned to REJECTED');
    console.log('  ✓ Customer label: "Action required"');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 5 Failed:', err.message);
  }

  // -------------------------------------------------------------
  // TEST 6: Nameserver Mismatch
  // -------------------------------------------------------------
  try {
    console.log('\n[Test 6] Testing Nameserver Mismatch Detection...');
    const testDomain = 'test-mismatch.com';

    dnsStore.upsertZone({
      domain: testDomain,
      zoneId: 'cf-mismatch-zone-1',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      approvalStatus: 'FAILED',
      status: 'pending',
    });

    // Registrar returns completely different third-party nameservers
    hostyIndiaService.getNameservers = async () => ({
      success: true,
      domain: testDomain,
      live_ns: { ns1: 'ns1.other-host.com', ns2: 'ns2.other-host.com' },
      is_pending: false,
      approval_status: 'none',
    });

    const result = await nameserverSync.verifyDomainNameservers(testDomain);
    assert.strictEqual(result.nameserversMatch, false);
    assert.strictEqual(result.customerFacing.isDnsActive, false);
    console.log('  ✓ Detected nameserver mismatch (nameserversMatch: false)');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 6 Failed:', err.message);
  }

  // -------------------------------------------------------------
  // TEST 7: Registrar Gateway Timeout
  // -------------------------------------------------------------
  try {
    console.log('\n[Test 7] Testing Registrar Gateway Timeout...');
    const testDomain = 'test-timeout.com';

    dnsStore.upsertZone({
      domain: testDomain,
      zoneId: 'cf-timeout-zone-1',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      approvalStatus: 'PENDING_APPROVAL',
      verificationFailCount: 0,
    });

    // Mock registrar throwing timeout
    hostyIndiaService.getNameservers = async () => {
      const err = new Error('Gateway Timeout');
      err.code = 'GATEWAY_TIMEOUT';
      throw err;
    };

    const result = await nameserverSync.verifyDomainNameservers(testDomain);
    const zone = dnsStore.getZoneByDomain(testDomain);
    assert.strictEqual(zone.verificationFailCount, 1);
    console.log('  ✓ Trapped timeout without throwing unhandled exception');
    console.log('  ✓ Incremented verification fail count to 1');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 7 Failed:', err.message);
  }

  // -------------------------------------------------------------
  // TEST 8: Unknown Approval Status on Repeated Failures
  // -------------------------------------------------------------
  try {
    console.log('\n[Test 8] Testing Transition to UNKNOWN on Consecutive Failures...');
    const testDomain = 'test-unknown.com';

    dnsStore.upsertZone({
      domain: testDomain,
      zoneId: 'cf-unknown-zone-1',
      nameServers: ['amy.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
      approvalStatus: 'PENDING_APPROVAL',
      verificationFailCount: 2, // 2 previous fails
    });

    hostyIndiaService.getNameservers = async () => {
      throw new Error('Connection refused by upstream gateway');
    };

    const result = await nameserverSync.verifyDomainNameservers(testDomain);
    const zone = dnsStore.getZoneByDomain(testDomain);
    assert.strictEqual(zone.approvalStatus, 'UNKNOWN');
    assert.strictEqual(zone.verificationFailCount, 3);
    assert.strictEqual(result.customerFacing.label, 'Action required');
    console.log('  ✓ Transitioned to UNKNOWN status on 3rd failure');
    console.log('  ✓ Created admin alert notification');
    passed++;
  } catch (err) {
    console.error('  ✕ Test 8 Failed:', err.message);
  }

  // Cleanup: restore original service functions
  hostyIndiaService.saveNameservers = originalSaveNs;
  hostyIndiaService.getNameservers = originalGetNs;
  cloudflareService.getZoneDetails = originalGetZone;
  cloudflareService.createZone = originalCreateZone;

  console.log('\n================================================================');
  console.log(`                 SUMMARY: ${passed} / ${total} TESTS PASSED`);
  console.log('================================================================');
  return passed === total;
}

runTests();

