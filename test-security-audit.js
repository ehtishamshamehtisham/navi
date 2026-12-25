const fs = require('fs');
const path = require('path');
require('dotenv').config();

console.log('================================================================');
console.log('            SECURITY & CREDENTIAL EXPOSURE AUDIT');
console.log('================================================================\n');

const secrets = [
  { name: 'CLOUDFLARE_API_TOKEN', val: process.env.CLOUDFLARE_API_TOKEN },
  { name: 'CLOUDFLARE_ACCOUNT_ID', val: process.env.CLOUDFLARE_ACCOUNT_ID },
  { name: 'HOSTYINDIA_API_KEY', val: process.env.HOSTYINDIA_API_KEY },
  { name: 'HOSTYINDIA_API_SECRET', val: process.env.HOSTYINDIA_API_SECRET },
  { name: 'HOSTYINDIA_RESELLER_ID', val: process.env.HOSTYINDIA_RESELLER_ID },
].filter(s => s.val && s.val.trim().length > 3);

console.log(`Auditing codebase against ${secrets.length} active environment secrets...`);

const publicFiles = [
  'public/index.html',
  'public/free-website.html',
  'public/application.html',
  'public/admin.html',
  'public/js/app.js',
  'public/css/style.css',
];

let leaksFound = 0;

for (const file of publicFiles) {
  const content = fs.readFileSync(file, 'utf8');
  for (const secret of secrets) {
    if (content.includes(secret.val)) {
      console.error(`  ✕ LEAK DETECTED: Secret "${secret.name}" found in public file ${file}!`);
      leaksFound++;
    }
  }
}

if (leaksFound === 0) {
  console.log('  ✓ Clean: Zero active environment secrets found in any public static frontend file.');
} else {
  console.error(`  ✕ FAILED: ${leaksFound} credentials leaked in frontend files!`);
}

// Check API responses from server
async function auditApiEndpoints() {
  console.log('\nAuditing Live Express API Endpoints for Secret Leaks...');
  const baseUrl = 'http://localhost:3000';
  const testEndpoints = [
    '/api/domains/balance',
    '/api/dns/status',
    '/api/admin/wallet',
    '/api/admin/orders',
    '/api/admin/applications',
    '/api/dns/zones',
  ];

  let apiLeaks = 0;
  for (const ep of testEndpoints) {
    try {
      const res = await fetch(`${baseUrl}${ep}`);
      const text = await res.text();
      for (const secret of secrets) {
        if (text.includes(secret.val)) {
          console.error(`  ✕ LEAK DETECTED: Secret "${secret.name}" found in API response from ${ep}!`);
          apiLeaks++;
        }
      }
    } catch (err) {
      console.warn(`  ⚠️ Could not fetch ${ep}: ${err.message}`);
    }
  }

  if (apiLeaks === 0) {
    console.log('  ✓ Clean: Zero secrets leaked in API response payloads.');
  } else {
    console.error(`  ✕ FAILED: ${apiLeaks} API leaks detected!`);
  }
}

auditApiEndpoints();

