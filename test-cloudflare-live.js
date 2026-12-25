require('dotenv').config();
const cloudflareService = require('./services/cloudflare');

async function testCloudflareLive() {
  console.log('====================================================');
  console.log('       CLOUDFLARE LIVE CONNECTION AUDIT');
  console.log('====================================================\n');

  // 1. Verify API Token
  try {
    console.log('[Test 1] Testing API Token Verification (/user/tokens/verify)...');
    const tokenInfo = await cloudflareService.verifyToken();
    console.log('  ✓ Token Verification: SUCCESS');
    console.log(`  ✓ Token Status: ${tokenInfo.status}`);
    console.log(`  ✓ Expires On: ${tokenInfo.expiresOn || 'No expiration set'}`);
  } catch (err) {
    console.error(`  ✕ Token verification failed: ${err.message} (Code: ${err.code || 'UNKNOWN'})`);
  }

  // 2. Test Account Access
  try {
    console.log('\n[Test 2] Testing Cloudflare Account Access...');
    const accountStatus = await cloudflareService.getAccountStatus();
    if (accountStatus.connected) {
      console.log('  ✓ Account Access: SUCCESS');
      console.log(`  ✓ Account Name: ${accountStatus.accountName}`);
    } else {
      console.log(`  ⚠️ Account Access Gate: ${accountStatus.error} (Code: ${accountStatus.code})`);
      if (accountStatus.code === 9109) {
        console.log('    Hint: IP restriction configured on token. Current outbound IP is restricted by Cloudflare dashboard policy.');
      }
    }
  } catch (err) {
    console.error(`  ✕ Account access failed: ${err.message}`);
  }

  // 3. Test Zone Listing
  try {
    console.log('\n[Test 3] Testing DNS Zone Listing (/zones)...');
    const zonesResult = await cloudflareService.listZones();
    console.log(`  ✓ Zone Listing: SUCCESS (Total: ${zonesResult.count})`);
    if (zonesResult.zones && zonesResult.zones.length > 0) {
      const z = zonesResult.zones[0];
      console.log(`  ✓ Sample Zone Name: ${z.name}`);
      console.log(`  ✓ Sample Zone Status: ${z.status}`);
      console.log(`  ✓ Sample Zone Nameservers: ${z.nameServers.join(', ')}`);
    } else {
      console.log('  ✓ No pre-existing DNS zones found in account.');
    }
  } catch (err) {
    console.log(`  ⚠️ Zone Listing Gate: ${err.message} (Code: ${err.code || 'UNKNOWN'})`);
    if (err.code === 9109) {
      console.log('    Hint: Requires whitelisting the current server IP in the Cloudflare API Token configuration.');
    }
  }

  console.log('\n====================================================');
  console.log('       CLOUDFLARE LIVE AUDIT COMPLETE');
  console.log('====================================================');
}

testCloudflareLive().catch((e) => {
  console.error('Fatal error in Cloudflare test:', e.message);
  process.exit(1);
});

