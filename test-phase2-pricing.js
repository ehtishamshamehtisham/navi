require('dotenv').config();
const assert = require('assert');
const { getDb } = require('./services/db');
const hostyIndia = require('./services/hostyIndia');
const pricingService = require('./services/pricingService');

async function runPhase2Tests() {
  console.log('====================================================');
  console.log('   WEBNAVI PHASE 2: REAL WHOLESALE PRICING TEST SUITE');
  console.log('====================================================\n');

  const db = getDb();

  // TEST 1: Database Schema Verification
  console.log('[Test 1] Verifying domain_tld_pricing table schema...');
  const tableInfo = db.prepare("PRAGMA table_info('domain_tld_pricing')").all();
  assert.ok(tableInfo.length > 0, 'domain_tld_pricing table must exist in SQLite');

  const columnNames = tableInfo.map(c => c.name);
  console.log('  Columns in domain_tld_pricing:', columnNames.join(', '));
  assert.ok(columnNames.includes('tld'), 'tld column required');
  assert.ok(columnNames.includes('wholesale_register'), 'wholesale_register column required');
  assert.ok(columnNames.includes('wholesale_renew'), 'wholesale_renew column required');
  assert.ok(columnNames.includes('wholesale_transfer'), 'wholesale_transfer column required');
  assert.ok(columnNames.includes('retail_register'), 'retail_register column required');
  assert.ok(columnNames.includes('retail_renew'), 'retail_renew column required');
  assert.ok(columnNames.includes('retail_transfer'), 'retail_transfer column required');
  assert.ok(columnNames.includes('currency'), 'currency column required');
  assert.ok(columnNames.includes('last_synced_at'), 'last_synced_at column required');
  console.log('  ✓ Test 1 Passed: Table schema verified with all required discrete columns.\n');

  // TEST 2: Existing Orders & Historical Records Preservation
  console.log('[Test 2] Verifying existing orders preservation (ORD-WN-94770)...');
  const existingOrder = db.prepare("SELECT * FROM orders WHERE order_id = 'ORD-WN-94770'").get();
  assert.ok(existingOrder, 'Existing order ORD-WN-94770 must exist and remain untouched');
  assert.strictEqual(existingOrder.domain, 'digitalproducthb.shop');
  assert.strictEqual(existingOrder.status, 'ACTIVE');
  assert.strictEqual(existingOrder.total_amount, 99);
  console.log(`  ✓ Test 2 Passed: Historical order ORD-WN-94770 intact (${existingOrder.domain}, ₹${existingOrder.total_amount}, ${existingOrder.status}).\n`);

  // TEST 3: Upstream HostyIndia getTldPricing API
  console.log('[Test 3] Testing hostyIndia.getTldPricing() live read-only call...');
  const upstreamData = await hostyIndia.getTldPricing();
  assert.strictEqual(upstreamData.success, true, 'Upstream response must be success');
  assert.strictEqual(upstreamData.currency, 'INR', 'Upstream currency must be INR');
  assert.ok(upstreamData.count >= 600, `Expected >= 600 TLDs, received ${upstreamData.count}`);
  assert.ok(upstreamData.pricing['.com'], 'Upstream must include .com pricing');
  assert.ok(upstreamData.pricing['.in'], 'Upstream must include .in pricing');

  const comData = upstreamData.pricing['.com'];
  const inData = upstreamData.pricing['.in'];
  console.log(`  Live upstream sample: .com register=₹${comData.register}, renew=₹${comData.renew}, transfer=₹${comData.transfer}`);
  console.log(`  Live upstream sample: .in register=₹${inData.register}, renew=₹${inData.renew}, transfer=₹${inData.transfer}`);
  console.log(`  ✓ Test 3 Passed: Successfully retrieved ${upstreamData.count} live TLDs from HostyIndia.\n`);

  // TEST 4: Synchronization into SQLite Database
  console.log('[Test 4] Testing pricingService.syncWholesalePricing()...');
  const syncResult = await pricingService.syncWholesalePricing();
  assert.strictEqual(syncResult.success, true, 'Synchronization must return success');
  assert.ok(syncResult.totalFetched >= 600, `Expected totalFetched >= 600, got ${syncResult.totalFetched}`);
  assert.strictEqual(syncResult.currency, 'INR');
  assert.ok(syncResult.syncedAt, 'Must include syncedAt timestamp');

  // Verify in database
  const countRow = db.prepare('SELECT COUNT(*) as count FROM domain_tld_pricing').get();
  console.log(`  Total rows in domain_tld_pricing after sync: ${countRow.count}`);
  assert.ok(countRow.count >= 600, `Database must contain >= 600 TLDs, found ${countRow.count}`);

  const comDb = pricingService.getTldPricing('.com');
  assert.ok(comDb, '.com record must exist in database');
  assert.strictEqual(comDb.wholesale_register, comData.register, 'Wholesale register must match supplier cost');
  assert.strictEqual(comDb.wholesale_renew, comData.renew, 'Wholesale renew must match supplier cost');
  assert.strictEqual(comDb.wholesale_transfer, comData.transfer, 'Wholesale transfer must match supplier cost');
  assert.strictEqual(comDb.retail_register, null, 'Requirement 4: retail_register must remain NULL (no auto-markup forced)');
  assert.strictEqual(comDb.retail_renew, null, 'Requirement 4: retail_renew must remain NULL (no auto-markup forced)');
  console.log('  ✓ Test 4 Passed: All TLD wholesale costs stored separately; retail prices remain NULL (no auto markup).\n');

  // TEST 5: Non-Overwriting of Retail Prices on Resync (Requirement 3)
  console.log('[Test 5] Testing that wholesale resync NEVER overwrites existing retail prices...');
  
  // Manually set custom retail prices for .com and .in (simulating admin input)
  const testRetailRegCom = 999.00;
  const testRetailRenewCom = 1199.00;
  const testRetailRegIn = 750.00;
  const testRetailRenewIn = 999.00;

  db.prepare(`
    UPDATE domain_tld_pricing 
    SET retail_register = ?, retail_renew = ?, allow_loss = 0 
    WHERE tld = '.com'
  `).run(testRetailRegCom, testRetailRenewCom);

  db.prepare(`
    UPDATE domain_tld_pricing 
    SET retail_register = ?, retail_renew = ?, allow_loss = 0 
    WHERE tld = '.in'
  `).run(testRetailRegIn, testRetailRenewIn);

  const beforeSyncCom = pricingService.getTldPricing('.com');
  assert.strictEqual(beforeSyncCom.retail_register, testRetailRegCom);
  assert.strictEqual(beforeSyncCom.retail_renew, testRetailRenewCom);

  // Trigger a second wholesale sync
  console.log('  Triggering second syncWholesalePricing() to verify protection of retail prices...');
  const secondSync = await pricingService.syncWholesalePricing();
  assert.strictEqual(secondSync.success, true);
  assert.ok(secondSync.updated >= 600, 'Existing rows should be updated rather than duplicated');

  const afterSyncCom = pricingService.getTldPricing('.com');
  const afterSyncIn = pricingService.getTldPricing('.in');

  assert.strictEqual(afterSyncCom.retail_register, testRetailRegCom, 'Retail register price for .com MUST be preserved');
  assert.strictEqual(afterSyncCom.retail_renew, testRetailRenewCom, 'Retail renew price for .com MUST be preserved');
  assert.strictEqual(afterSyncIn.retail_register, testRetailRegIn, 'Retail register price for .in MUST be preserved');
  assert.strictEqual(afterSyncIn.retail_renew, testRetailRenewIn, 'Retail renew price for .in MUST be preserved');

  console.log(`  .com preserved: retail_register=₹${afterSyncCom.retail_register}, retail_renew=₹${afterSyncCom.retail_renew}`);
  console.log(`  .in preserved: retail_register=₹${afterSyncIn.retail_register}, retail_renew=₹${afterSyncIn.retail_renew}`);
  console.log('  ✓ Test 5 Passed: Retail prices were 100% preserved and never overwritten by wholesale sync.\n');

  // TEST 6: Summary Stats & Queries
  console.log('[Test 6] Testing summary query and TLD lookup helper...');
  const syncInfo = pricingService.getLastSyncInfo();
  assert.ok(syncInfo.totalCount >= 600);
  assert.ok(syncInfo.lastSyncedAt);
  console.log(`  Sync info: totalCount=${syncInfo.totalCount}, activeCount=${syncInfo.activeCount}, lastSyncedAt=${syncInfo.lastSyncedAt}`);

  const dotNet = pricingService.getTldPricing('net'); // test without dot
  assert.ok(dotNet, 'Lookup should normalize and find .net');
  assert.strictEqual(dotNet.tld, '.net');
  console.log(`  .net wholesale register=₹${dotNet.wholesale_register}, renew=₹${dotNet.wholesale_renew}`);
  console.log('  ✓ Test 6 Passed: Summary statistics and normalized lookups verified.\n');

  console.log('====================================================');
  console.log('       ALL PHASE 2 VERIFICATION TESTS PASSED!       ');
  console.log('====================================================');
}

runPhase2Tests().catch(err => {
  console.error('\n❌ Test failure:', err);
  process.exit(1);
});

