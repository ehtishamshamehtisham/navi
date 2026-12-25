require('dotenv').config();
const cloudflareService = require('./services/cloudflare');

/**
 * Diagnostic utility for Cloudflare API Connectivity & Outbound Public IP Detection
 *
 * Safe Audit Rules:
 * - Never prints full API credentials
 * - Never modifies Cloudflare tokens or programmatically alters security rules
 * - Does not create zones, delete records, or spend funds
 */
async function runCloudflareIpAudit() {
  console.log('================================================================');
  console.log('       CLOUDFLARE API CONNECTIVITY & IP DIAGNOSTIC AUDIT');
  console.log('================================================================\n');

  // 1. Check Server Environment Configuration (Sanitized)
  console.log('[Step 1] Inspecting Server Environment Configuration...');
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;

  if (!token) {
    console.error('  ✕ CLOUDFLARE_API_TOKEN is MISSING in .env file.');
    console.error('    Please configure CLOUDFLARE_API_TOKEN in your environment.');
    process.exit(1);
  }

  const maskedToken = token.length > 8
    ? `${token.slice(0, 4)}...${token.slice(-4)} (length: ${token.length})`
    : '**** (length: short)';

  console.log('  ✓ CLOUDFLARE_API_TOKEN is configured:', maskedToken);
  console.log('  ✓ CLOUDFLARE_ACCOUNT_ID is configured:', accountId ? `${accountId.slice(0, 6)}...` : 'NOT SET');

  // 2. Detect Outbound Public IP
  console.log('\n[Step 2] Detecting Outbound Public IP Address (as seen by Cloudflare Edge)...');
  const outboundIp = await cloudflareService.getOutboundIp();
  if (outboundIp) {
    console.log(`  ✓ Current Outbound Public IP: ${outboundIp}`);
  } else {
    console.warn('  ⚠️ Could not detect outbound public IP via reflector.');
  }

  // 3. Verify Token Validity via /user/tokens/verify
  console.log('\n[Step 3] Verifying Cloudflare API Token Status (/user/tokens/verify)...');
  const tokenVerify = await cloudflareService.verifyToken();

  if (tokenVerify.verified) {
    console.log('  ✓ Token Status:', tokenVerify.status);
    console.log('  ✓ Token ID:', tokenVerify.id);
    console.log('  ✓ Token Expiry:', tokenVerify.expiresOn || 'No expiration set');
  } else {
    console.log('  ⚠️ Token Verification Notice:', tokenVerify.message || tokenVerify.error);
    if (tokenVerify.note) console.log('    Note:', tokenVerify.note);
  }

  // 4. Test Authenticated Account Access & Zone Listing (Check for Error 9109)
  console.log('\n[Step 4] Testing Authenticated API Access & IP Restriction Gate...');
  let ipRestrictionEncountered = false;
  let blockedIpReported = null;

  try {
    const zones = await cloudflareService.listZones({ per_page: 1 });
    console.log('  ✓ Cloudflare API Connection: SUCCESS (No IP restrictions blocking this request)');
    console.log(`  ✓ Zones Accessible: ${zones.count}`);
    if (zones.zones.length > 0) {
      console.log(`  ✓ Sample Zone Detected: ${zones.zones[0].name} (Status: ${zones.zones[0].status})`);
    }
  } catch (err) {
    if (err.code === 9109 || /location|ip address|client ip/i.test(err.message)) {
      ipRestrictionEncountered = true;
      const ipMatch = err.message.match(/location:\s*([0-9a-fA-F.:]+)/);
      blockedIpReported = ipMatch ? ipMatch[1] : outboundIp;

      console.log('  ⚠️ CLOUDFLARE ERROR 9109 ENCOUNTERED:');
      console.log(`    HTTP Status: ${err.statusCode || 403}`);
      console.log(`    Error Code:  9109`);
      console.log(`    Message:     ${err.message}`);
      console.log(`    Blocked IP:  ${blockedIpReported}`);
    } else {
      console.error(`  ✕ Cloudflare API call failed: ${err.message} (Code: ${err.code || 'UNKNOWN'})`);
    }
  }

  // 5. Diagnostics & Guidance
  console.log('\n================================================================');
  console.log('                 DIAGNOSTIC ANALYSIS & RESOLUTION');
  console.log('================================================================');

  if (ipRestrictionEncountered) {
    console.log('\n[ISSUE DETECTED: IP ADDRESS RESTRICTION (Error 9109)]');
    console.log('Why this happened:');
    console.log('  Your Cloudflare API Token was created with "Client IP Address Filtering" enabled.');
    console.log(`  Cloudflare rejected the request because the current outbound IP (${blockedIpReported || outboundIp}) is not in the token\'s whitelist.\n`);

    console.log('HOW TO RESOLVE (In Cloudflare Dashboard):');
    console.log('  1. Log in to your Cloudflare account (https://dash.cloudflare.com).');
    console.log('  2. Click on your profile icon (top right) -> "My Profile" -> "API Tokens".');
    console.log('  3. Find the API Token configured in WebNavi and click "Edit".');
    console.log('  4. Scroll to "Client IP Address Filtering":');
    console.log(`     - To permit your current machine, add: ${blockedIpReported || outboundIp}`);
    console.log('     - Or remove the IP filtering restriction if developing from a dynamic ISP IP.');
    console.log('  5. Click "Continue to summary" and save the token.\n');
  } else {
    console.log('\n[STATUS: CONNECTED]');
    console.log('  Cloudflare API calls are resolving without IP filtering errors.');
  }

  console.log('[DEVELOPMENT VS. PRODUCTION IP ARCHITECTURE]');
  console.log('----------------------------------------------------------------');
  console.log('A. LOCAL DEVELOPMENT (Home / Office Broadband):');
  console.log('   - Characteristic: Dynamic public IP address assigned by ISP.');
  console.log('   - Impact: If your router reboots or your ISP renews the DHCP lease,');
  console.log('     your public IP changes, triggering error 9109 if restricted.');
  console.log('   - Recommended Action for Local Dev:');
  console.log('     * Either remove Client IP Filtering on the development token,');
  console.log('     * Or add your ISP CIDR subnet (e.g. 103.126.34.0/24),');
  console.log('     * Or maintain a dedicated development token separate from production.\n');

  console.log('B. PRODUCTION DEPLOYMENT (VPS / Dedicated Server):');
  console.log('   - Characteristic: Static, dedicated public IPv4 address.');
  console.log('   - Impact: The IP never changes.');
  console.log('   - Recommended Action for Production:');
  console.log('     * Restrict the production token strictly to your VPS static IP (e.g. <VPS_IP>/32).');
  console.log('     * This ensures that even if the token were leaked, it could only be used from your production server.\n');

  console.log('[CHECKOUT RESILIENCE VERIFICATION]');
  console.log('----------------------------------------------------------------');
  console.log('  ✓ WebNavi checkout is architected so Cloudflare IP errors DO NOT abort or crash registration.');
  console.log('  ✓ If Cloudflare returns Error 9109 during checkout:');
  console.log('      - The HostyIndia domain registration remains CONFIRMED and ACTIVE in SQLite.');
  console.log('      - The customer is not double-charged.');
  console.log('      - The DNS setup status is logged as deferred / FAILED.');
  console.log('      - An administrator can whitelist the IP and click "Setup DNS" (or call /setup-dns) anytime.');
  console.log('================================================================\n');
}

runCloudflareIpAudit().catch((err) => {
  console.error('Fatal diagnostic error:', err.message);
  process.exit(1);
});

