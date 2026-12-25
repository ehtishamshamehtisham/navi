require('dotenv').config();
const cf = require('./services/cloudflare');

async function retest() {
  console.log('========================================================');
  console.log('          CLOUDFLARE RE-TEST AFTER IP UPDATE');
  console.log('========================================================');

  // Check 1: User Token Verify
  console.log('\n[1/3] Testing GET /user/tokens/verify:');
  const tokenVer = await cf.verifyToken();
  console.log('  HTTP Status / Code :', tokenVer.statusCode || (tokenVer.verified ? 200 : 'N/A'));
  console.log('  Verified           :', tokenVer.verified);
  if (tokenVer.verified) {
    console.log('  Token ID           :', tokenVer.id);
    console.log('  Token Status       :', tokenVer.status);
  } else {
    console.log('  Message            :', tokenVer.message || tokenVer.error);
    console.log('  Note               :', tokenVer.note || '');
  }

  // Check 2: Account Status
  console.log('\n[2/3] Testing Account Information (GET /accounts):');
  const accStatus = await cf.getAccountStatus();
  console.log('  Connected          :', accStatus.connected);
  console.log('  Account ID         :', accStatus.accountId);
  console.log('  Account Name       :', accStatus.accountName);
  console.log('  Account Type       :', accStatus.type || 'standard');
  if (accStatus.error) {
    console.log('  Error              :', accStatus.error);
  }

  // Check 3: List Zones
  console.log('\n[3/3] Testing List Zones (GET /zones):');
  try {
    const zonesRes = await cf.listZones();
    console.log('  Cloudflare Success :', zonesRes.success);
    console.log('  Total Zones Found  :', zonesRes.count);
    if (zonesRes.zones && zonesRes.zones.length > 0) {
      zonesRes.zones.forEach((z, i) => {
        console.log(`  [Zone ${i + 1}] ID: ${z.zoneId} | Domain: ${z.name} | Status: ${z.status} | Nameservers: ${z.nameServers.join(', ')}`);
      });
    } else {
      console.log('  Result             : 0 zones found (Account has no active/pending zones yet)');
    }
  } catch (err) {
    console.log('  Cloudflare Success : false');
    console.log('  HTTP Status        :', err.statusCode);
    console.log('  Error Code         :', err.code);
    console.log('  Error Message      :', err.message);
  }

  console.log('\n========================================================');
  console.log('                 RE-TEST COMPLETE');
  console.log('========================================================');
}

retest();

