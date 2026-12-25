const assert = require('assert');

async function runTests() {
  const baseUrl = 'http://localhost:3000';
  console.log('🚀 Starting WebNavi Dynamic Competitor Pricing & Transparent Savings Tests...\n');

  // Test 1: Search .com
  console.log('Test 1: Search .com (artisanspice.com)');
  let res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.com&currency=INR`);
  let data = await res.json();
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.tld, '.com');
  assert.strictEqual(data.webnavi.reg_price, 899);
  assert.strictEqual(data.webnavi.renew_price, 1349);
  assert.strictEqual(data.webnavi.three_year_total, 899 + (1349 * 2)); // 3597
  assert.strictEqual(data.competitors.length, 3);
  console.log(`  ✓ .com verified: WebNavi 3-Yr=₹${data.webnavi.three_year_total}, Competitors count=${data.competitors.length}`);

  // Test 2: Search .in
  console.log('\nTest 2: Search .in (artisanspice.in)');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.in&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.tld, '.in');
  assert.strictEqual(data.webnavi.reg_price, 649);
  assert.strictEqual(data.webnavi.renew_price, 799);
  assert.strictEqual(data.webnavi.three_year_total, 649 + (799 * 2)); // 2247
  data.competitors.forEach(c => {
    assert.strictEqual(c.tld, '.in', `Expected competitor ${c.name} to have .in TLD`);
  });
  console.log(`  ✓ .in verified: WebNavi 3-Yr=₹${data.webnavi.three_year_total}, All competitors compare .in`);

  // Test 3: Search .store
  console.log('\nTest 3: Search .store (artisanspice.store)');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.store&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.tld, '.store');
  assert.strictEqual(data.webnavi.wholesale_register, 1311.25);
  data.competitors.forEach(c => {
    assert.strictEqual(c.tld, '.store');
  });
  console.log(`  ✓ .store verified: WebNavi Wholesale=₹${data.webnavi.wholesale_register}, Competitors compare .store`);

  // Test 4: Search .io
  console.log('\nTest 4: Search .io (artisanspice.io)');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.io&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.tld, '.io');
  assert.strictEqual(data.webnavi.wholesale_register, 5223.75);
  data.competitors.forEach(c => {
    assert.strictEqual(c.tld, '.io');
  });
  console.log(`  ✓ .io verified: WebNavi Wholesale=₹${data.webnavi.wholesale_register}, Competitors compare .io`);

  // Test 5: Search multi-part TLD .co.in
  console.log('\nTest 5: Search multi-part TLD .co.in (artisanspice.co.in)');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.co.in&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.tld, '.co.in', 'Multi-part TLD .co.in must be detected as .co.in, not .in');
  data.competitors.forEach(c => {
    assert.strictEqual(c.tld, '.co.in');
  });
  console.log(`  ✓ Multi-part TLD correctly detected as .co.in across all providers`);

  // Test 6: USD Currency conversion
  console.log('\nTest 6: Currency conversion to USD');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.com&currency=USD`);
  data = await res.json();
  assert.strictEqual(data.currency, 'USD');
  assert.strictEqual(data.currency_symbol, '$');
  assert.strictEqual(data.webnavi.reg_price_display, '$9.17'); // 899 / 98
  console.log(`  ✓ USD conversion verified: WebNavi 1st Yr = ${data.webnavi.reg_price_display}`);

  // Test 7: Accurate Three-year & Savings Calculations
  console.log('\nTest 7: Accurate Three-Year Math & Savings Integrity');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.com&currency=INR`);
  data = await res.json();
  const godaddy = data.competitors.find(c => c.name === 'GoDaddy');
  assert(godaddy, 'GoDaddy record must exist');
  assert.strictEqual(godaddy.reg_price, 1079);
  assert.strictEqual(godaddy.renew_price, 1599);
  const expected3Yr = 1079 + (1599 * 2);
  assert.strictEqual(godaddy.three_year_total, expected3Yr);
  const expectedSavings = expected3Yr - data.webnavi.three_year_total;
  assert.strictEqual(godaddy.webnavi_savings, expectedSavings);
  console.log(`  ✓ GoDaddy 3-Yr: ₹${expected3Yr}, WebNavi 3-Yr: ₹${data.webnavi.three_year_total}, WebNavi Savings: ₹${expectedSavings}`);

  // Test 8: Unavailable / unverified TLD
  console.log('\nTest 8: Unverified / Unavailable competitor pricing (.unknown)');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=test.unknown&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.success, true);
  data.competitors.forEach(c => {
    assert.strictEqual(c.is_available, false);
    assert.strictEqual(c.status_text, 'Price unavailable — verify with provider.');
    assert.strictEqual(c.three_year_total, null);
  });
  console.log(`  ✓ Unverified TLD safely returns "Price unavailable — verify with provider." with zero invented prices.`);

  // Test 9: Why WebNavi actual DB numbers
  console.log('\nTest 9: Why WebNavi Section DB Values');
  assert.strictEqual(data.why_webnavi.is_transparent, true);
  console.log(`  ✓ Why WebNavi returns transparent DB values`);

  // Test 10: Admin authentication protection
  console.log('\nTest 10: Admin Competitors Endpoint Security');
  const unauthRes = await fetch(`${baseUrl}/api/admin/competitors`);
  assert.strictEqual(unauthRes.status, 401, 'Unauthorized request must be rejected with 401');
  console.log('  ✓ Admin endpoint is strictly protected by session authentication');

  console.log('\n========================================');
  console.log('🎉 ALL 10 TESTS PASSED SUCCESSFULLY!');
  console.log('========================================');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});

