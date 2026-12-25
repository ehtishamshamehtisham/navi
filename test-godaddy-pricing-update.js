const assert = require('assert');

async function runTests() {
  const baseUrl = 'http://localhost:3000';
  console.log('🚀 Starting WebNavi GoDaddy Pricing (.com & .in) Verification Suite...\n');

  // Test 1 & 2: Search .com domain and verify GoDaddy .com prices
  console.log('Test 1 & 2: Search .com domain and verify all four GoDaddy .com prices');
  let res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.com&currency=INR`);
  let data = await res.json();
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.tld, '.com');

  const godaddyCom = data.competitors.find(c => c.name === 'GoDaddy');
  assert(godaddyCom, 'GoDaddy .com record must exist');
  assert.strictEqual(godaddyCom.is_available, true, 'GoDaddy .com must be available');
  assert.strictEqual(godaddyCom.is_user_provided, true, 'GoDaddy .com must be flagged as user-provided');
  assert.strictEqual(godaddyCom.verified_at, null, 'GoDaddy .com must not have an invented verification date');
  assert.strictEqual(godaddyCom.verification_status, 'User-provided pricing pending independent source verification');

  // Verify exact 4 prices for .com
  assert.strictEqual(godaddyCom.term_options.term_1yr, 1079, '1-Year price must be ₹1,079');
  assert.strictEqual(godaddyCom.term_options.term_2yr, 2148, '2-Years price must be ₹2,148');
  assert.strictEqual(godaddyCom.term_options.term_3yr_upfront, 3199, '3-Years price must be ₹3,199');
  assert.strictEqual(godaddyCom.term_options.renewal_per_year, 1599, 'Renewal must be ₹1,599/year');
  console.log('  ✓ GoDaddy .com verified: 1-Yr=₹1,079, 2-Yr=₹2,148, 3-Yr Upfront=₹3,199, Standard Renewal=₹1,599/yr');

  // Test 3 & 4: Search .in domain and verify GoDaddy .in prices
  console.log('\nTest 3 & 4: Search .in domain and verify all four GoDaddy .in prices');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.in&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.success, true);
  assert.strictEqual(data.tld, '.in');

  const godaddyIn = data.competitors.find(c => c.name === 'GoDaddy');
  assert(godaddyIn, 'GoDaddy .in record must exist');
  assert.strictEqual(godaddyIn.is_available, true, 'GoDaddy .in must be available');
  assert.strictEqual(godaddyIn.is_user_provided, true, 'GoDaddy .in must be flagged as user-provided');
  assert.strictEqual(godaddyIn.verified_at, null, 'GoDaddy .in must not have an invented verification date');
  assert.strictEqual(godaddyIn.verification_status, 'User-provided pricing pending independent source verification');

  // Verify exact 4 prices for .in
  assert.strictEqual(godaddyIn.term_options.term_1yr, 599, '1-Year price must be ₹599');
  assert.strictEqual(godaddyIn.term_options.term_2yr, 1198, '2-Years price must be ₹1,198');
  assert.strictEqual(godaddyIn.term_options.term_3yr_upfront, 1799, '3-Years price must be ₹1,799');
  assert.strictEqual(godaddyIn.term_options.renewal_per_year, 899, 'Renewal must be ₹899/year');
  console.log('  ✓ GoDaddy .in verified: 1-Yr=₹599, 2-Yr=₹1,198, 3-Yr Upfront=₹1,799, Standard Renewal=₹899/yr');

  // Test 5: Verify Registration-term calculations (3-year upfront)
  console.log('\nTest 5: Verify Registration-term calculations (3-year upfront)');
  assert.strictEqual(godaddyCom.term_options.upfront_3yr_total, 3199, '.com 3-year upfront total must be ₹3,199');
  assert.strictEqual(godaddyIn.term_options.upfront_3yr_total, 1799, '.in 3-year upfront total must be ₹1,799');
  console.log('  ✓ Upfront 3-Year totals: .com = ₹3,199, .in = ₹1,799');

  // Test 6: Verify Annual renewal calculations
  console.log('\nTest 6: Verify Annual renewal calculations (1-Yr + 2 renewals & 2-Yr + 1 renewal)');
  // .com: 1,079 + 1,599 + 1,599 = 4,277
  assert.strictEqual(godaddyCom.term_options.term_1yr_renew_total, 4277, '.com 1-yr + 2 renewals must equal ₹4,277');
  // .com: 2,148 + 1,599 = 3,747
  assert.strictEqual(godaddyCom.term_options.term_2yr_renew_total, 3747, '.com 2-yr + 1 renewal must equal ₹3,747');
  // .in: 599 + 899 + 899 = 2,397
  assert.strictEqual(godaddyIn.term_options.term_1yr_renew_total, 2397, '.in 1-yr + 2 renewals must equal ₹2,397');
  // .in: 1,198 + 899 = 2,097
  assert.strictEqual(godaddyIn.term_options.term_2yr_renew_total, 2097, '.in 2-yr + 1 renewal must equal ₹2,097');
  console.log('  ✓ .com calculations: 1-Yr + 2 renewals = ₹4,277 | 2-Yr + 1 renewal = ₹3,747');
  console.log('  ✓ .in calculations: 1-Yr + 2 renewals = ₹2,397 | 2-Yr + 1 renewal = ₹2,097');

  // Test 7: Confirm Hostinger pricing remains unchanged
  console.log('\nTest 7: Confirm Hostinger pricing remains unchanged');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.com&currency=INR`);
  data = await res.json();
  const hostingerCom = data.competitors.find(c => c.name === 'Hostinger');
  assert(hostingerCom, 'Hostinger .com must exist');
  assert.strictEqual(hostingerCom.reg_price, 499, 'Hostinger .com reg price must remain ₹499');
  assert.strictEqual(hostingerCom.renew_price, 1499, 'Hostinger .com renew price must remain ₹1,499');
  assert.strictEqual(hostingerCom.three_year_total, 499 + (1499 * 2), 'Hostinger .com 3-year total must remain ₹3,497');

  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.in&currency=INR`);
  data = await res.json();
  const hostingerIn = data.competitors.find(c => c.name === 'Hostinger');
  assert(hostingerIn, 'Hostinger .in must exist');
  assert.strictEqual(hostingerIn.reg_price, 499, 'Hostinger .in reg price must remain ₹499');
  assert.strictEqual(hostingerIn.renew_price, 799, 'Hostinger .in renew price must remain ₹799');
  assert.strictEqual(hostingerIn.three_year_total, 499 + (799 * 2), 'Hostinger .in 3-year total must remain ₹2,097');
  console.log('  ✓ Hostinger pricing intact: .com (₹499 / ₹1,499), .in (₹499 / ₹799)');

  // Test 8: Confirm Namecheap pricing remains unchanged
  console.log('\nTest 8: Confirm Namecheap pricing remains unchanged');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.com&currency=INR`);
  data = await res.json();
  const namecheapCom = data.competitors.find(c => c.name === 'Namecheap');
  assert(namecheapCom, 'Namecheap .com must exist');
  assert.strictEqual(namecheapCom.reg_price, 999, 'Namecheap .com reg price must remain ₹999');
  assert.strictEqual(namecheapCom.renew_price, 1449, 'Namecheap .com renew price must remain ₹1,449');
  assert.strictEqual(namecheapCom.three_year_total, 999 + (1449 * 2), 'Namecheap .com 3-year total must remain ₹3,897');

  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.in&currency=INR`);
  data = await res.json();
  const namecheapIn = data.competitors.find(c => c.name === 'Namecheap');
  assert(namecheapIn, 'Namecheap .in must exist');
  assert.strictEqual(namecheapIn.reg_price, 749, 'Namecheap .in reg price must remain ₹749');
  assert.strictEqual(namecheapIn.renew_price, 899, 'Namecheap .in renew price must remain ₹899');
  assert.strictEqual(namecheapIn.three_year_total, 749 + (899 * 2), 'Namecheap .in 3-year total must remain ₹2,547');
  console.log('  ✓ Namecheap pricing intact: .com (₹999 / ₹1,449), .in (₹749 / ₹899)');

  // Test 9: Confirm WebNavi pricing remains unchanged
  console.log('\nTest 9: Confirm WebNavi pricing remains unchanged');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.com&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.webnavi.reg_price, 899, 'WebNavi .com reg price must remain ₹899');
  assert.strictEqual(data.webnavi.renew_price, 1349, 'WebNavi .com renew price must remain ₹1,349');
  assert.strictEqual(data.webnavi.three_year_total, 3597, 'WebNavi .com 3-year total must remain ₹3,597');

  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.in&currency=INR`);
  data = await res.json();
  assert.strictEqual(data.webnavi.reg_price, 649, 'WebNavi .in reg price must remain ₹649');
  assert.strictEqual(data.webnavi.renew_price, 799, 'WebNavi .in renew price must remain ₹799 (or DB config)');
  assert.strictEqual(data.webnavi.three_year_total, 649 + (799 * 2), 'WebNavi .in 3-year total must remain ₹2,247');
  console.log('  ✓ WebNavi pricing intact: .com = ₹899 / ₹1,349 (3-Yr: ₹3,597), .in = ₹649 / ₹799 (3-Yr: ₹2,247)');

  // Test 10: Confirm no other TLD uses these GoDaddy prices
  console.log('\nTest 10: Confirm no other TLD uses these GoDaddy prices');
  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.store&currency=INR`);
  data = await res.json();
  const godaddyStore = data.competitors.find(c => c.name === 'GoDaddy');
  assert(godaddyStore, 'GoDaddy .store must exist');
  assert.strictEqual(godaddyStore.reg_price, 199, 'GoDaddy .store must retain ₹199 promo rate');
  assert.strictEqual(godaddyStore.renew_price, 5499, 'GoDaddy .store must retain ₹5,499 renewal');
  assert.strictEqual(godaddyStore.has_term_options, false, 'GoDaddy .store must NOT have .com/.in term options');

  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.io&currency=INR`);
  data = await res.json();
  const godaddyIo = data.competitors.find(c => c.name === 'GoDaddy');
  assert(godaddyIo, 'GoDaddy .io must exist');
  assert.strictEqual(godaddyIo.reg_price, 5999, 'GoDaddy .io must retain ₹5,999 rate');
  assert.strictEqual(godaddyIo.renew_price, 6999, 'GoDaddy .io must retain ₹6,999 rate');
  assert.strictEqual(godaddyIo.has_term_options, false, 'GoDaddy .io must NOT have .com/.in term options');

  res = await fetch(`${baseUrl}/api/domains/competitors?domain=artisanspice.co.in&currency=INR`);
  data = await res.json();
  const godaddyCoIn = data.competitors.find(c => c.name === 'GoDaddy');
  assert(godaddyCoIn, 'GoDaddy .co.in must exist');
  assert.strictEqual(godaddyCoIn.reg_price, 399, 'GoDaddy .co.in must retain ₹399 rate');
  assert.strictEqual(godaddyCoIn.renew_price, 899, 'GoDaddy .co.in must retain ₹899 rate');
  assert.strictEqual(godaddyCoIn.has_term_options, false, 'GoDaddy .co.in must NOT have .com/.in term options');
  console.log('  ✓ Confirmed .store, .io, .co.in retain their own distinct pricing without term options leak');

  console.log('\n========================================');
  console.log('🎉 ALL 10 GODADDY PRICING TESTS PASSED!');
  console.log('========================================');
}

runTests().catch(err => {
  console.error('\n❌ Test failure:', err);
  process.exit(1);
});

