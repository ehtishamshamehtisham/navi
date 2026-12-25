require('dotenv').config();
const hostyIndiaService = require('./services/hostyindia');

async function testHostyIndiaSafe() {
  console.log('====================================================');
  console.log('       HOSTYINDIA SAFE API CONNECTION AUDIT');
  console.log('====================================================\n');

  // 1. Test Reseller Wallet Balance
  try {
    console.log('[Test 1] Testing Reseller Wallet Balance (action=balance)...');
    const wallet = await hostyIndiaService.getBalance();
    console.log('  ✓ Reseller Wallet Check: SUCCESS');
    console.log(`  ✓ Currency: ${wallet.currency}`);
    console.log(`  ✓ Available Balance: ₹ ${Number(wallet.balance).toFixed(2)} (${wallet.formatted_balance})`);
    console.log(`  ✓ Active Domains Managed: ${wallet.active_domains}`);
  } catch (err) {
    console.error(`  ✕ Wallet check failed: ${err.message} (Code: ${err.code || 'UNKNOWN'})`);
  }

  // 2. Test Domain Availability Check (action=check)
  try {
    console.log('\n[Test 2] Testing Safe Domain Availability Lookup (action=check)...');
    const safeTestDomain = 'webnavi-audit-safe-test-2026.com';
    const check = await hostyIndiaService.checkDomainAvailability(safeTestDomain);
    console.log(`  ✓ Domain Availability Check for "${safeTestDomain}": SUCCESS`);
    console.log(`  ✓ Is Available: ${check.is_available}`);
    console.log(`  ✓ Status: ${check.availability_status}`);
    console.log(`  ✓ Registration Price: ₹ ${check.price} ${check.currency}`);
    console.log(`  ✓ Renewal Price: ₹ ${check.renew_price} ${check.currency}`);
    console.log(`  ✓ Registry Message: ${check.message}`);
  } catch (err) {
    console.error(`  ✕ Availability lookup failed: ${err.message} (Code: ${err.code || 'UNKNOWN'})`);
  }

  console.log('\n====================================================');
  console.log('       HOSTYINDIA SAFE AUDIT COMPLETE');
  console.log('====================================================');
}

testHostyIndiaSafe().catch((e) => {
  console.error('Fatal error in HostyIndia test:', e.message);
  process.exit(1);
});

