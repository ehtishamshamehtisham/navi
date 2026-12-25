/**
 * WebNavi Phase 3 Test Suite: Admin Retail Pricing Management
 * 
 * Tests:
 * 1. Admin Authentication & Authorization Protection
 * 2. GET /api/admin/pricing - Catalog retrieval with 649 TLDs, wholesale costs, margins
 * 3. Search, Filter (configured/unconfigured/loss), and Pagination
 * 4. Single TLD Pricing Update (Retail Reg & Renew set with positive profit margin)
 * 5. Loss Prevention Safeguard - Warning triggered when retail < wholesale cost
 * 6. Explicit Loss Approval Override - Successfully saves loss-making price when allow_loss: true
 * 7. Wholesale Resync Non-Overwrite Guarantee - Custom retail prices 100% preserved
 * 8. Safe Bulk Pricing Engine - Applies margin across unconfigured TLDs safely
 * 9. Privacy & Public Isolation Check - Wholesale costs & profit margins NOT leaked to public APIs
 * 10. Existing Domain Order Preservation - Order ORD-WN-94770 intact and untouched
 */

require('dotenv').config();
const http = require('http');
const db = require('./services/db').getDb();
const { syncWholesalePricing } = require('./services/pricingService');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'password';
const BASIC_AUTH = 'Basic ' + Buffer.from(`${ADMIN_USER}:${ADMIN_PASS}`).toString('base64');

function makeRequest({ method = 'GET', path, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: PORT,
      path,
      method,
      headers: {
        ...headers
      }
    };
    if (body) {
      const data = typeof body === 'string' ? body : JSON.stringify(body);
      options.headers['Content-Type'] = 'application/json';
      options.headers['Content-Length'] = Buffer.byteLength(data);
    }

    const req = http.request(options, (res) => {
      let rawData = '';
      res.on('data', chunk => rawData += chunk);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(rawData); } catch (e) {}
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: json || rawData
        });
      });
    });

    req.on('error', reject);
    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function runTests() {
  console.log('====================================================');
  console.log('🚀 RUNNING PHASE 3 ADMIN PRICING VERIFICATION SUITE');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(desc, condition, details = '') {
    if (condition) {
      console.log(`✅ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${desc} ${details ? '(' + details + ')' : ''}`);
      failed++;
    }
  }

  try {
    // ----------------------------------------------------
    // TEST 1: Admin Authentication & Authorization
    // ----------------------------------------------------
    console.log('--- TEST 1: Admin Auth & Security Protection ---');
    const unauthRes = await makeRequest({ path: '/api/admin/pricing' });
    assert('Unauthenticated access to /api/admin/pricing is blocked (401)', unauthRes.statusCode === 401);

    const badAuthRes = await makeRequest({
      path: '/api/admin/pricing',
      headers: { 'Authorization': 'Basic ' + Buffer.from('wrong:creds').toString('base64') }
    });
    assert('Invalid credentials access is rejected (401)', badAuthRes.statusCode === 401);

    const authRes = await makeRequest({
      path: '/api/admin/pricing',
      headers: { 'Authorization': BASIC_AUTH }
    });
    assert('Authenticated admin request succeeds (200 OK)', authRes.statusCode === 200);

    // ----------------------------------------------------
    // TEST 2: GET /api/admin/pricing Catalog Retrieval
    // ----------------------------------------------------
    console.log('\n--- TEST 2: Catalog Retrieval & Metrics ---');
    assert('Catalog includes metrics summary', !!authRes.body.metrics);
    assert('Total TLD count is 649', authRes.body.metrics.totalCount === 649, `Got ${authRes.body.metrics.totalCount}`);
    assert('Default pagination limit 50 items returned', authRes.body.items.length === 50);

    const sample = authRes.body.items[0];
    assert('Item has TLD name', typeof sample.tld === 'string');
    assert('Item has wholesale_register in INR', typeof sample.wholesale_register === 'number' && sample.wholesale_register > 0);
    assert('Item has wholesale_renew in INR', typeof sample.wholesale_renew === 'number' && sample.wholesale_renew > 0);
    assert('Item has wholesale_transfer in INR', typeof sample.wholesale_transfer === 'number');

    // ----------------------------------------------------
    // TEST 3: Search, Filter, and Pagination
    // ----------------------------------------------------
    console.log('\n--- TEST 3: Search, Filter, and Pagination ---');
    const searchRes = await makeRequest({
      path: '/api/admin/pricing?search=.com',
      headers: { 'Authorization': BASIC_AUTH }
    });
    assert('Search for .com finds exact or substring match', searchRes.body.items.some(i => i.tld === '.com' || i.tld === 'com'));

    const unconfRes = await makeRequest({
      path: '/api/admin/pricing?filter=unconfigured',
      headers: { 'Authorization': BASIC_AUTH }
    });
    assert('Unconfigured filter returns list with unconfigured items', unconfRes.body.items.length > 0);

    const page2Res = await makeRequest({
      path: '/api/admin/pricing?page=2&limit=25',
      headers: { 'Authorization': BASIC_AUTH }
    });
    assert('Pagination page 2 returns 25 items', page2Res.body.items.length === 25);
    assert('Pagination metadata page is 2', page2Res.body.pagination.page === 2);

    // ----------------------------------------------------
    // TEST 4: Single TLD Pricing Update (Profitable)
    // ----------------------------------------------------
    console.log('\n--- TEST 4: Single TLD Price Update (Profitable Margin) ---');
    // For .com: wholesale_register is ₹849, wholesale_renew is ₹1099, wholesale_transfer is ₹1099.
    // Set retail_register to ₹999, retail_renew to ₹1149, retail_transfer to ₹1199
    const updateRes = await makeRequest({
      method: 'POST',
      path: '/api/admin/pricing/update',
      headers: { 'Authorization': BASIC_AUTH },
      body: {
        tld: 'com',
        retail_register: 999.00,
        retail_renew: 1149.00,
        retail_transfer: 1199.00
      }
    });
    assert('Profitable retail update succeeds with HTTP 200', updateRes.statusCode === 200);
    assert('Response returns updated pricing row', updateRes.body.success === true && (updateRes.body.pricing.tld === '.com' || updateRes.body.pricing.tld === 'com'));
    assert('Profit register is calculated correctly (₹999 - ₹849 = ₹150)', Math.round(updateRes.body.pricing.profit_register) === 150, `Got ${updateRes.body.pricing.profit_register}`);
    assert('Profit renew is calculated correctly (₹1149 - ₹1099 = ₹50)', Math.round(updateRes.body.pricing.profit_renew) === 50, `Got ${updateRes.body.pricing.profit_renew}`);

    // Verify database persistence directly
    const comRow = db.prepare('SELECT * FROM domain_tld_pricing WHERE tld = ?').get('.com');
    assert('Database persisted retail_register = 999', comRow.retail_register === 999);
    assert('Database persisted retail_renew = 1149', comRow.retail_renew === 1149);

    // ----------------------------------------------------
    // TEST 5: Loss Prevention Safeguard
    // ----------------------------------------------------
    console.log('\n--- TEST 5: Loss Prevention Safeguard ---');
    // Attempt to set retail below wholesale cost (e.g. ₹500 when wholesale is ₹849) without allow_loss
    const lossAttemptRes = await makeRequest({
      method: 'POST',
      path: '/api/admin/pricing/update',
      headers: { 'Authorization': BASIC_AUTH },
      body: {
        tld: 'com',
        retail_register: 500.00,
        retail_renew: 500.00,
        allow_loss: false
      }
    });
    assert('Loss-making price attempt is blocked with HTTP 400', lossAttemptRes.statusCode === 400);
    assert('Error code is LOSS_WARNING', lossAttemptRes.body.code === 'LOSS_WARNING');
    assert('requiresApproval is true', lossAttemptRes.body.requiresApproval === true);
    assert('Detailed loss warnings are provided', lossAttemptRes.body.warnings && lossAttemptRes.body.warnings.length > 0);

    // Verify DB was NOT updated to the loss price
    const comRowAfterLoss = db.prepare('SELECT retail_register FROM domain_tld_pricing WHERE tld = ?').get('.com');
    assert('Retail price in DB was not overwritten by blocked loss request', comRowAfterLoss.retail_register === 999);

    // ----------------------------------------------------
    // TEST 6: Explicit Loss Approval Override
    // ----------------------------------------------------
    console.log('\n--- TEST 6: Explicit Loss Approval Override ---');
    // Test explicit approval for a promo TLD, e.g., .org with allow_loss: true
    const orgWholesale = db.prepare('SELECT wholesale_register FROM domain_tld_pricing WHERE tld = ?').get('.org');
    const lossApproveRes = await makeRequest({
      method: 'POST',
      path: '/api/admin/pricing/update',
      headers: { 'Authorization': BASIC_AUTH },
      body: {
        tld: 'org',
        retail_register: orgWholesale.wholesale_register - 100, // 100 loss
        retail_renew: orgWholesale.wholesale_register + 200,
        retail_transfer: orgWholesale.wholesale_register + 200,
        allow_loss: true
      }
    });
    assert('Loss-making price with explicit allow_loss: true succeeds (200 OK)', lossApproveRes.statusCode === 200);
    assert('DB records allow_loss flag as 1', lossApproveRes.body.pricing.allow_loss === 1);
    assert('Profit is negative and flagged as loss', lossApproveRes.body.pricing.profit_register < 0);

    // ----------------------------------------------------
    // TEST 7: Wholesale Synchronization Non-Overwrite Guarantee
    // ----------------------------------------------------
    console.log('\n--- TEST 7: Wholesale Sync Non-Overwrite Guarantee ---');
    // Run syncWholesalePricing and check that .com and .org retail prices are 100% preserved
    const syncRes = await makeRequest({
      method: 'POST',
      path: '/api/admin/pricing/sync',
      headers: { 'Authorization': BASIC_AUTH }
    });
    assert('Wholesale sync endpoint succeeds (200 OK)', syncRes.statusCode === 200);
    assert('Wholesale sync reports totalFetched', syncRes.body.totalFetched === 649);

    const comAfterSync = db.prepare('SELECT * FROM domain_tld_pricing WHERE tld = ?').get('.com');
    assert('Sync preserved .com retail_register = 999', comAfterSync.retail_register === 999);
    assert('Sync preserved .com retail_renew = 1149', comAfterSync.retail_renew === 1149);

    const orgAfterSync = db.prepare('SELECT * FROM domain_tld_pricing WHERE tld = ?').get('.org');
    assert('Sync preserved .org retail_register', orgAfterSync.retail_register === orgWholesale.wholesale_register - 100);

    // Reset .org test override back to null so we don't leave unwanted loss entries
    db.prepare('UPDATE domain_tld_pricing SET retail_register = NULL, retail_renew = NULL, retail_transfer = NULL, allow_loss = 0 WHERE tld = ?').run('.org');

    // ----------------------------------------------------
    // TEST 8: Safe Bulk Pricing Engine
    // ----------------------------------------------------
    console.log('\n--- TEST 8: Safe Bulk Pricing Engine ---');
    // Bulk apply a fixed ₹120.00 markup to unconfigured scope:
    const bulkRes = await makeRequest({
      method: 'POST',
      path: '/api/admin/pricing/bulk',
      headers: { 'Authorization': BASIC_AUTH },
      body: {
        scope: 'unconfigured',
        strategy: 'fixed',
        reg_val: 120.00,
        renew_val: 150.00
      }
    });
    assert('Bulk update succeeds (200 OK)', bulkRes.statusCode === 200);
    assert('Bulk update returns updatedCount', bulkRes.body.updatedCount > 0);

    // Verify .com (already configured) was NOT changed by 'unconfigured' scope
    const comAfterBulk = db.prepare('SELECT retail_register FROM domain_tld_pricing WHERE tld = ?').get('.com');
    assert('Bulk unconfigured scope did not overwrite existing configured .com price', comAfterBulk.retail_register === 999);

    // Reset bulk test rows back to NULL to maintain clean unconfigured catalog state
    db.prepare('UPDATE domain_tld_pricing SET retail_register = NULL, retail_renew = NULL, retail_transfer = NULL WHERE tld != ?').run('.com');

    // ----------------------------------------------------
    // TEST 9: Privacy & Public Isolation Check
    // ----------------------------------------------------
    console.log('\n--- TEST 9: Privacy & Public Isolation Check ---');
    // Ensure public search or pricing endpoints never leak wholesale costs or profit margins
    const publicSearchRes = await makeRequest({
      path: '/api/domains/search?domain=webnavitestdomain.com'
    });
    const publicBodyStr = JSON.stringify(publicSearchRes.body);
    assert('Public domain search does not leak wholesale_register', !publicBodyStr.includes('wholesale_register'));
    assert('Public domain search does not leak wholesale_cost', !publicBodyStr.includes('wholesale_cost'));
    assert('Public domain search does not leak profit_register', !publicBodyStr.includes('profit_register'));
    assert('Public domain search does not leak profit_renew', !publicBodyStr.includes('profit_renew'));

    // ----------------------------------------------------
    // TEST 10: Existing Domain Order & History Preservation
    // ----------------------------------------------------
    console.log('\n--- TEST 10: Existing Domain Order Preservation ---');
    const existingOrder = db.prepare('SELECT * FROM orders WHERE order_id = ?').get('ORD-WN-94770');
    assert('Order ORD-WN-94770 exists in database', !!existingOrder);
    assert('Domain is digitalproducthb.shop', existingOrder.domain === 'digitalproducthb.shop');
    assert('Order status is ACTIVE', existingOrder.status === 'ACTIVE');
    assert('Total amount is preserved (₹99)', existingOrder.total_amount === 99);

    // ----------------------------------------------------
    // FINAL SUMMARY
    // ----------------------------------------------------
    console.log('\n====================================================');
    console.log(`🏁 PHASE 3 VERIFICATION COMPLETE: ${passed} PASSED, ${failed} FAILED`);
    console.log('====================================================');

    process.exit(failed === 0 ? 0 : 1);

  } catch (err) {
    console.error('Fatal error during test run:', err);
    process.exit(1);
  }
}

runTests();
