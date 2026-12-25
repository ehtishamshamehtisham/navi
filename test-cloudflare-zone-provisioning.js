require('dotenv').config();
const cloudflareService = require('./services/cloudflare');

/**
 * Safe Cloudflare Zone Provisioning Test
 * 
 * Safety Rules:
 * 1. Checks if the zone exists first.
 * 2. If existing, retrieves details without modifying anything.
 * 3. If new, provisions the zone on Cloudflare and retrieves assigned nameservers.
 * 4. Never touches HostyIndia or registrar nameservers.
 * 5. Never creates or deletes DNS records.
 * 6. Never deletes any zone.
 * 7. Never prints API tokens or secrets.
 * 8. Stops if TEST_DOMAIN is missing.
 */
async function testCloudflareZoneProvisioning() {
  console.log('====================================================');
  console.log('    CLOUDFLARE SAFE ZONE PROVISIONING AUDIT');
  console.log('====================================================\n');

  // 1. Verify TEST_DOMAIN environment variable
  const rawDomain = process.env.TEST_DOMAIN;
  if (!rawDomain || typeof rawDomain !== 'string' || !rawDomain.trim()) {
    console.error('⛔ ERROR: TEST_DOMAIN environment variable is not configured.');
    console.error('\nTo safely test Cloudflare zone provisioning with a domain you own:');
    console.error('1. Set TEST_DOMAIN in your backend .env file:');
    console.error('   TEST_DOMAIN=yourdomain.com');
    console.error('2. Or run via shell:');
    console.error('   $env:TEST_DOMAIN="yourdomain.com"; node test-cloudflare-zone-provisioning.js\n');
    console.error('Execution halted: No domain was modified or provisioned.');
    process.exit(1);
  }

  const domain = rawDomain.trim().toLowerCase();

  // Basic domain format check
  if (!domain.includes('.') || domain.length < 4 || /\s/.test(domain)) {
    console.error(`⛔ ERROR: "${domain}" is not a valid domain name.`);
    process.exit(1);
  }

  console.log(`Auditing Cloudflare configuration for domain: "${domain}"`);
  console.log('----------------------------------------------------');

  let zoneRecord = null;
  let isExistingZone = false;

  // 2. Check if zone already exists in Cloudflare account
  try {
    console.log('[Step 1] Checking if zone already exists in Cloudflare account...');
    zoneRecord = await cloudflareService.getZoneByName(domain);
    isExistingZone = true;
    console.log('  ✓ Zone already exists in your Cloudflare account.');
    console.log('  ✓ Retaining existing zone without modifying DNS records or settings.');
  } catch (lookupErr) {
    if (lookupErr.code === 'ZONE_NOT_FOUND' || lookupErr.statusCode === 404) {
      console.log('  ✓ Zone not found in Cloudflare account. Proceeding to safe provisioning...');
    } else {
      console.error(`  ✕ Cloudflare lookup error: ${lookupErr.message} (Code: ${lookupErr.code || 'UNKNOWN'})`);
      if (lookupErr.code === 9109) {
        console.error('    Hint: IP restriction policy on Cloudflare API Token restricts requests from current IP.');
      }
      process.exit(1);
    }
  }

  // 3. If zone does not exist, provision it safely
  if (!isExistingZone) {
    try {
      console.log('[Step 2] Provisioning new DNS zone on Cloudflare...');
      zoneRecord = await cloudflareService.createZone(domain);
      console.log('  ✓ Cloudflare DNS zone created successfully.');
    } catch (createErr) {
      console.error(`  ✕ Cloudflare zone creation failed: ${createErr.message} (Code: ${createErr.code || 'UNKNOWN'})`);
      if (createErr.code === 9109) {
        console.error('    Hint: IP restriction policy on Cloudflare API Token restricts requests from current IP.');
      }
      process.exit(1);
    }
  }

  // 4. Validate assigned nameservers
  console.log('\n[Step 3] Validating assigned nameservers...');
  const nameServers = Array.isArray(zoneRecord.nameServers)
    ? zoneRecord.nameServers.map((s) => s.trim().toLowerCase()).filter(Boolean)
    : [];

  if (nameServers.length < 2) {
    console.error(`  ✕ Validation Error: Cloudflare returned fewer than 2 nameservers (${nameServers.length} found).`);
    process.exit(1);
  }

  // Ensure no placeholder nameservers
  if (nameServers.some((ns) => /webnavi\.net/i.test(ns))) {
    console.error('  ✕ Validation Error: Placeholder nameservers detected!');
    process.exit(1);
  }

  console.log('  ✓ Valid Cloudflare nameservers confirmed (at least 2 present).');
  console.log('  ✓ Zero placeholder nameservers detected.');

  // 5. Display honest audit results
  console.log('\n====================================================');
  console.log('             PROVISIONING AUDIT RESULTS');
  console.log('====================================================');
  console.log(`Domain:               ${domain}`);
  console.log(`Zone Status:          ${isExistingZone ? 'PRE-EXISTING (Retained)' : 'NEWLY CREATED'}`);
  console.log(`Cloudflare Zone ID:   ${zoneRecord.zoneId}`);
  console.log(`Cloudflare Status:    ${zoneRecord.status}`);
  console.log(`Assigned Nameserver 1:${nameServers[0]}`);
  console.log(`Assigned Nameserver 2:${nameServers[1]}`);
  if (nameServers.length > 2) {
    for (let i = 2; i < nameServers.length; i++) {
      console.log(`Assigned Nameserver ${i + 1}:${nameServers[i]}`);
    }
  }
  console.log('----------------------------------------------------');
  console.log('Safety Confirmation:');
  console.log('• HostyIndia API was NOT contacted.');
  console.log('• No money or wallet balance was deducted.');
  console.log('• Registrar nameservers were NOT altered.');
  console.log('• No DNS records were created or deleted.');
  console.log('====================================================');
}

testCloudflareZoneProvisioning().catch((err) => {
  console.error('Unexpected error in zone provisioning script:', err.message);
  process.exit(1);
});

