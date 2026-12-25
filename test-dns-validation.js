require('dotenv').config();
const cloudflareService = require('./services/cloudflare');

function testDnsValidation() {
  console.log('=== 1. TESTING DNS RECORD VALIDATION LOGIC ===\n');

  const testCases = [
    {
      name: 'Valid A record',
      record: { type: 'A', name: 'app', content: '192.0.2.1', ttl: 3600, proxied: true },
      shouldPass: true,
    },
    {
      name: 'Invalid A record (bad IPv4)',
      record: { type: 'A', name: 'app', content: '999.999.999.999' },
      shouldPass: false,
    },
    {
      name: 'Valid AAAA record',
      record: { type: 'AAAA', name: 'ipv6', content: '2001:db8::1', ttl: 300 },
      shouldPass: true,
    },
    {
      name: 'Invalid AAAA record (bad IPv6)',
      record: { type: 'AAAA', name: 'ipv6', content: 'not-an-ipv6' },
      shouldPass: false,
    },
    {
      name: 'Valid CNAME record',
      record: { type: 'CNAME', name: 'www', content: 'example.com', proxied: true },
      shouldPass: true,
    },
    {
      name: 'Valid MX record with priority',
      record: { type: 'MX', name: '@', content: 'mail.example.com', priority: 10 },
      shouldPass: true,
    },
    {
      name: 'Invalid MX record (missing priority)',
      record: { type: 'MX', name: '@', content: 'mail.example.com' },
      shouldPass: false,
    },
    {
      name: 'Valid TXT record (SPF / Verification)',
      record: { type: 'TXT', name: '@', content: 'v=spf1 include:_spf.google.com ~all' },
      shouldPass: true,
    },
    {
      name: 'Invalid Unsupported record type',
      record: { type: 'UNKNOWN_TYPE', name: 'test', content: '1.2.3.4' },
      shouldPass: false,
    },
    {
      name: 'Missing name and content',
      record: { type: 'A' },
      shouldPass: false,
    },
  ];

  let passedTests = 0;
  for (const tc of testCases) {
    const errors = cloudflareService.validateDnsRecord(tc.record);
    const passed = tc.shouldPass ? errors.length === 0 : errors.length > 0;
    if (passed) {
      console.log(`[PASS] ${tc.name}`);
      passedTests++;
    } else {
      console.log(`[FAIL] ${tc.name} -> Unexpected errors:`, errors);
    }
  }

  console.log(`\nValidation Suite Result: ${passedTests}/${testCases.length} tests passed.\n`);
  return passedTests === testCases.length;
}

async function testListZonesLive() {
  console.log('=== 2. TESTING OPERATION 1: LIST EXISTING CLOUDFLARE ZONES ===\n');
  try {
    const result = await cloudflareService.listZones();
    console.log('Live Cloudflare listZones() response:');
    console.log(`  Success: ${result.success}`);
    console.log(`  Zone Count: ${result.count}`);
    if (result.zones && result.zones.length > 0) {
      result.zones.forEach((z) => {
        console.log(`  - Zone ID: ${z.zoneId} | Domain: ${z.name} | Status: ${z.status} | Nameservers: ${z.nameServers.join(', ')}`);
      });
    } else {
      console.log('  No zones currently exist in this Cloudflare account.');
    }
    return true;
  } catch (err) {
    console.log(`Cloudflare API call returned error:`);
    console.log(`  HTTP Status: ${err.statusCode}`);
    console.log(`  Error Code:  ${err.code}`);
    console.log(`  Message:     ${err.message}`);
    return false;
  }
}

async function main() {
  testDnsValidation();
  await testListZonesLive();
}

main();

