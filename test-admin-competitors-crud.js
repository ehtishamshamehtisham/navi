const assert = require('assert');
require('dotenv').config();

async function testAdminCrud() {
  const baseUrl = 'http://localhost:3000';
  console.log('Testing Admin Competitors CRUD API with X-Admin-Key...');

  const adminKey = process.env.ADMIN_API_KEY;
  const headers = {
    'Content-Type': 'application/json',
    'x-admin-key': adminKey
  };

  // 1. Get all competitors
  const listRes = await fetch(`${baseUrl}/api/admin/competitors`, { headers });
  assert.strictEqual(listRes.status, 200);
  const listData = await listRes.json();
  assert(listData.success);
  assert(listData.items.length >= 15);
  console.log(`  ✓ Admin GET returned ${listData.items.length} benchmarks`);

  // 2. Insert new test competitor
  const createRes = await fetch(`${baseUrl}/api/admin/competitors`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      tld: '.tech',
      competitor_name: 'GoDaddy',
      reg_price: 299,
      renew_price: 3999,
      term_years: 1,
      currency: 'INR',
      conditions: '1st year promo rate.',
      whois_privacy: 'Included',
      source_url: 'https://www.godaddy.com/en-in/domains/tech-domain',
      verified_at: '2026-11-12',
      is_verified: 1,
      is_active: 1
    })
  });
  assert.strictEqual(createRes.status, 200);
  const createData = await createRes.json();
  assert(createData.success);
  const newId = createData.result.id;
  console.log(`  ✓ Admin POST created benchmark #${newId}`);

  // 3. Verify public API reflects .tech GoDaddy
  const pubRes = await fetch(`${baseUrl}/api/domains/competitors?tld=.tech&currency=INR`);
  const pubData = await pubRes.json();
  const godaddyTech = pubData.competitors.find(c => c.name === 'GoDaddy');
  assert(godaddyTech && godaddyTech.is_available === true && godaddyTech.reg_price === 299);
  console.log('  ✓ Public API dynamically displays newly added benchmark');

  // 4. Delete the test record
  const delRes = await fetch(`${baseUrl}/api/admin/competitors/${newId}`, {
    method: 'DELETE',
    headers
  });
  assert.strictEqual(delRes.status, 200);
  console.log(`  ✓ Admin DELETE removed benchmark #${newId}`);

  console.log('\n========================================');
  console.log('🎉 Admin Competitors CRUD verification complete!');
  console.log('========================================');
}

testAdminCrud().catch(err => {
  console.error('❌ Admin test failed:', err);
  process.exit(1);
});
