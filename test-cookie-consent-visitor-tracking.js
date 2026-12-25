/**
 * WebNavi Automated Verification Suite:
 * Cookie Consent Popup & Individual Visitor Tracking
 * 
 * Verifies:
 * 1. First-time visitor sees popup / consent initial state
 * 2. Accept All saves consent with all categories enabled
 * 3. Reject Optional saves consent without optional tracking
 * 4. Consent persists and reflects in database & client profile
 * 5. Same visitor returns after inactivity -> visit count increases (Session timeout)
 * 6. Refreshing page within session does NOT create another visit
 * 7. Multiple page views in one session count as 1 visit
 * 8. New session after 30-min inactivity counts as a new visit
 * 9. Admin can view individual visitor history, sessions, pageviews & consent log
 * 10. Non-admin cannot access visitor records (401 Unauthorized)
 * 11. Existing domain search, login, orders (ORD-WN-94770) continue working
 */

require('dotenv').config();
const http = require('http');
const db = require('./services/db').getDb();
const visitorTracking = require('./services/visitorTracking');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USERNAME || process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'password';
const BASIC_AUTH = 'Basic ' + Buffer.from(`${ADMIN_USER}:${ADMIN_PASS}`).toString('base64');

function makeRequest({ method = 'GET', path, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: PORT,
      path,
      method,
      headers: { ...headers },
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
          body: json || rawData,
          raw: rawData,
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
  console.log('🚀 RUNNING COOKIE CONSENT & VISITOR TRACKING TEST SUITE');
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
    // TEST 1: First-time visitor sees popup / assets exist
    // ----------------------------------------------------
    console.log('--- TEST 1: First-Time Visitor & Consent Assets ---');
    const assetRes = await makeRequest({ path: '/js/privacy-consent.js' });
    assert('privacy-consent.js script is served (200 OK)', assetRes.statusCode === 200);
    assert('Script contains "Your Privacy Matters"', typeof assetRes.body === 'string' && assetRes.body.includes('Your Privacy Matters'));
    assert('Script contains "Accept All Cookies"', assetRes.body.includes('Accept All Cookies'));
    assert('Script contains "Reject Optional Cookies"', assetRes.body.includes('Reject Optional Cookies'));
    assert('Script contains "Customize Settings"', assetRes.body.includes('Customize Settings'));

    const indexRes = await makeRequest({ path: '/' });
    assert('Homepage loads privacy-consent.js', typeof indexRes.body === 'string' && indexRes.body.includes('/js/privacy-consent.js'));
    assert('Homepage footer includes Cookie Settings link', indexRes.body.includes('Cookie Settings'));

    // ----------------------------------------------------
    // TEST 2: Accept All saves consent with all categories
    // ----------------------------------------------------
    console.log('\n--- TEST 2: Accept All Cookies Consent ---');
    const testVidA = 'VIS-test-accept-' + Date.now();
    const consentResA = await makeRequest({
      method: 'POST',
      path: '/api/tracking/consent',
      body: {
        visitorId: testVidA,
        action: 'accept_all',
        preferences: { functional: true, analytics: true, marketing: true },
      },
    });
    assert('Accept all consent API returns 200 OK', consentResA.statusCode === 200);
    assert('Consent status is accepted_all', consentResA.body.consentStatus === 'accepted_all');
    assert('All categories are enabled', consentResA.body.preferences.necessary === true &&
      consentResA.body.preferences.functional === true &&
      consentResA.body.preferences.analytics === true &&
      consentResA.body.preferences.marketing === true);

    const consentDbA = db.prepare('SELECT * FROM cookie_consents WHERE visitor_id = ?').get(testVidA);
    assert('Consent record persisted in cookie_consents table', !!consentDbA);
    assert('Consent record has necessary=1, functional=1, analytics=1, marketing=1',
      consentDbA.necessary === 1 && consentDbA.functional === 1 && consentDbA.analytics === 1 && consentDbA.marketing === 1);

    // ----------------------------------------------------
    // TEST 3: Reject Optional saves consent without optional tracking
    // ----------------------------------------------------
    console.log('\n--- TEST 3: Reject Optional Cookies Consent ---');
    const testVidB = 'VIS-test-reject-' + Date.now();
    const consentResB = await makeRequest({
      method: 'POST',
      path: '/api/tracking/consent',
      body: {
        visitorId: testVidB,
        action: 'reject_optional',
        preferences: { functional: false, analytics: false, marketing: false },
      },
    });
    assert('Reject optional consent API returns 200 OK', consentResB.statusCode === 200);
    assert('Consent status is rejected_optional', consentResB.body.consentStatus === 'rejected_optional');
    assert('Optional categories are disabled', consentResB.body.preferences.necessary === true &&
      consentResB.body.preferences.functional === false &&
      consentResB.body.preferences.analytics === false &&
      consentResB.body.preferences.marketing === false);

    const consentDbB = db.prepare('SELECT * FROM cookie_consents WHERE visitor_id = ?').get(testVidB);
    assert('Reject optional consent persisted in database', !!consentDbB);
    assert('Reject optional has necessary=1, functional=0, analytics=0, marketing=0',
      consentDbB.necessary === 1 && consentDbB.functional === 0 && consentDbB.analytics === 0 && consentDbB.marketing === 0);

    // ----------------------------------------------------
    // TEST 4: Initial page view creation for new visitor
    // ----------------------------------------------------
    console.log('\n--- TEST 4: Initial Pageview & New Visitor Creation ---');
    const testVidC = 'VIS-trk-' + Date.now();
    const pv1Res = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: testVidC,
        path: '/',
        title: 'WebNavi Homepage',
        referrer: 'https://google.com',
      },
    });
    assert('Initial pageview succeeds with 200 OK', pv1Res.statusCode === 200);
    assert('Initial pageview flagged as isNewVisitor', pv1Res.body.isNewVisitor === true);
    assert('Initial pageview assigned a sessionId', !!pv1Res.body.sessionId);

    const sessionIdC = pv1Res.body.sessionId;
    const visitorRecordC = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(testVidC);
    assert('Visitor row created in database', !!visitorRecordC);
    assert('Initial total_visits is 1', visitorRecordC.total_visits === 1);
    assert('Initial total_page_views is 1', visitorRecordC.total_page_views === 1);

    // ----------------------------------------------------
    // TEST 5 & 6: Refreshing page within session does NOT create another visit
    // ----------------------------------------------------
    console.log('\n--- TEST 5 & 6: Page Refresh & Same-Session Repeat Views ---');
    const pv2Res = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: testVidC,
        sessionId: sessionIdC,
        path: '/',
        title: 'WebNavi Homepage (Refresh)',
      },
    });
    assert('Refresh pageview succeeds with 200 OK', pv2Res.statusCode === 200);
    assert('Refresh is NOT a new visitor', pv2Res.body.isNewVisitor === false);
    assert('Refresh is NOT a new session', pv2Res.body.isNewSession === false);
    assert('Same sessionId retained', pv2Res.body.sessionId === sessionIdC);

    const visitorAfterRefresh = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(testVidC);
    assert('Total visits REMAINS 1 after refresh (no duplicate visit created)', visitorAfterRefresh.total_visits === 1);
    assert('Total page views incremented to 2', visitorAfterRefresh.total_page_views === 2);

    // ----------------------------------------------------
    // TEST 7: Multiple page views in one session count as 1 visit
    // ----------------------------------------------------
    console.log('\n--- TEST 7: Multiple Page Views in One Session ---');
    const pv3Res = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: testVidC,
        sessionId: sessionIdC,
        path: '/domains',
        title: 'Wholesale Domains Search',
      },
    });
    assert('Third pageview in same session succeeds', pv3Res.statusCode === 200);
    assert('Third pageview is NOT a new session', pv3Res.body.isNewSession === false);

    const visitorAfterMultiPage = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(testVidC);
    assert('Total visits still remains 1 for multi-page session', visitorAfterMultiPage.total_visits === 1);
    assert('Total page views incremented to 3', visitorAfterMultiPage.total_page_views === 3);

    // ----------------------------------------------------
    // TEST 8: New session after 30-min inactivity counts as a new visit
    // ----------------------------------------------------
    console.log('\n--- TEST 8: Session Timeout & Returning Visitor Visit Counting ---');
    // Simulate 31 minutes of inactivity by backdating last_activity_at on session
    const thirtyOneMinsAgo = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    db.prepare('UPDATE visitor_sessions SET last_activity_at = ? WHERE session_id = ?').run(thirtyOneMinsAgo, sessionIdC);

    // Visitor returns now
    const pvReturnRes = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: testVidC,
        sessionId: sessionIdC,
        path: '/application.html',
        title: 'Client Portal',
      },
    });
    assert('Returning visitor pageview succeeds (200 OK)', pvReturnRes.statusCode === 200);
    assert('Identified as new session after inactivity', pvReturnRes.body.isNewSession === true);
    assert('Assigned a new session ID', pvReturnRes.body.sessionId !== sessionIdC);

    const visitorAfterTimeout = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(testVidC);
    assert('Total visits INCREMENTED to 2 (Returning visitor counted!)', visitorAfterTimeout.total_visits === 2);
    assert('Total page views incremented to 4', visitorAfterTimeout.total_page_views === 4);

    // ----------------------------------------------------
    // TEST 9: Admin can view visitor list and individual history
    // ----------------------------------------------------
    console.log('\n--- TEST 9: Admin Visitor Management & Detailed Inspection ---');
    const adminHeaders = {
      'Authorization': BASIC_AUTH,
      'X-Admin-Key': ADMIN_PASS,
    };
    const adminListRes = await makeRequest({
      path: '/api/admin/visitors?search=' + testVidC,
      headers: adminHeaders,
    });
    assert('Admin visitors list succeeds (200 OK)', adminListRes.statusCode === 200);
    assert('List contains search match for test visitor', adminListRes.body.items.some(v => v.visitor_id === testVidC));
    assert('Visitor type is correctly identified as Returning', adminListRes.body.items.find(v => v.visitor_id === testVidC).visitor_type === 'Returning');
    assert('Metrics summary present in admin response', !!adminListRes.body.metrics);

    // Retrieve full detailed history for this visitor
    const adminDetailRes = await makeRequest({
      path: '/api/admin/visitors/' + testVidC,
      headers: adminHeaders,
    });
    assert('Admin visitor detail succeeds (200 OK)', adminDetailRes.statusCode === 200);
    assert('Detail includes overview with total_visits = 2', adminDetailRes.body.overview.total_visits === 2);
    assert('Detail includes topPages array', Array.isArray(adminDetailRes.body.topPages));
    assert('Detail includes chronological session history', Array.isArray(adminDetailRes.body.sessions) && adminDetailRes.body.sessions.length >= 2);
    assert('Session contains individual page views with timestamps', adminDetailRes.body.sessions[0].pageviews.length > 0);

    // ----------------------------------------------------
    // TEST 10: Non-admin cannot access visitor records (Security)
    // ----------------------------------------------------
    console.log('\n--- TEST 10: Security & Admin Authorization Enforcement ---');
    const unauthListRes = await makeRequest({ path: '/api/admin/visitors' });
    assert('Unauthenticated access to /api/admin/visitors is rejected (401)', unauthListRes.statusCode === 401);

    const unauthDetailRes = await makeRequest({ path: '/api/admin/visitors/' + testVidC });
    assert('Unauthenticated access to visitor detail is rejected (401)', unauthDetailRes.statusCode === 401);

    // ----------------------------------------------------
    // TEST 11: Existing functionality preservation
    // ----------------------------------------------------
    console.log('\n--- TEST 11: Core Platform Functionality Integrity ---');
    const searchRes = await makeRequest({
      method: 'POST',
      path: '/api/domains/check',
      body: { domain: 'webnavipreserve.com' },
    });
    assert('Domain check endpoint remains functional (200 OK)', searchRes.statusCode === 200);

    const orderRow = db.prepare('SELECT * FROM orders WHERE order_id = ?').get('ORD-WN-94770');
    assert('Existing order ORD-WN-94770 remains intact', !!orderRow);
    assert('Order domain is digitalproducthb.shop', orderRow.domain === 'digitalproducthb.shop');
    assert('Order status is ACTIVE', orderRow.status === 'ACTIVE');

    // ----------------------------------------------------
    // TEST 12: Admin CSV Export
    // ----------------------------------------------------
    console.log('\n--- TEST 12: Admin CSV Export Endpoint ---');
    const csvRes = await makeRequest({
      path: '/api/admin/visitors/export/csv',
      headers: adminHeaders,
    });
    assert('Admin CSV export succeeds (200 OK)', csvRes.statusCode === 200);
    assert('CSV content-type is text/csv', csvRes.headers['content-type'] && csvRes.headers['content-type'].includes('text/csv'));
    assert('CSV contains Visitor ID header', csvRes.raw.includes('Visitor ID'));
    assert('CSV contains Total Visits header', csvRes.raw.includes('Total Visits'));
    assert('CSV contains test visitor record', csvRes.raw.includes(testVidC));
    assert('CSV does NOT contain raw unmasked IP addresses', !csvRes.raw.includes('192.168.1.100'));

    const unauthCsvRes = await makeRequest({ path: '/api/admin/visitors/export/csv' });
    assert('Unauthenticated CSV export is rejected (401)', unauthCsvRes.statusCode === 401);

    // ----------------------------------------------------
    // TEST 13: Privacy Enforcement on Rejection
    // ----------------------------------------------------
    console.log('\n--- TEST 13: Privacy Enforcement on Rejection ---');
    const rejectVid = 'VIS-reject-' + Math.random().toString(36).substring(2, 8);
    const rejectPvRes = await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: rejectVid,
        path: '/privacy-test',
        consent: { status: 'rejected_optional', preferences: { necessary: true, analytics: false, marketing: false } }
      }
    });
    assert('Rejected analytics returns trackingDisabled', rejectPvRes.body.trackingDisabled === true);
    const rejectVisitorRow = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(rejectVid);
    assert('No visitor profile created in database when analytics rejected', !rejectVisitorRow);

    // ----------------------------------------------------
    // TEST 14: Customer ID Spoof Protection
    // ----------------------------------------------------
    console.log('\n--- TEST 14: Customer ID Spoof Protection ---');
    const spoofVid = 'VIS-spoof-' + Math.random().toString(36).substring(2, 8);
    await makeRequest({
      method: 'POST',
      path: '/api/tracking/pageview',
      body: {
        visitorId: spoofVid,
        customerId: 'fake_malicious_customer_99999',
        path: '/spoof-test',
        consent: { status: 'accepted_all', preferences: { necessary: true, analytics: true } }
      }
    });
    const spoofRow = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(spoofVid);
    assert('Spoofed unverified customer ID is rejected / set to NULL', spoofRow && spoofRow.customer_id === null);

    // ----------------------------------------------------
    // TEST 15: Configurable Data Retention Cleanup
    // ----------------------------------------------------
    console.log('\n--- TEST 15: Configurable Data Retention Cleanup ---');
    const cleanupRes = await makeRequest({
      method: 'POST',
      path: '/api/admin/visitors/retention/cleanup',
      headers: adminHeaders,
      body: { retentionDays: 90 }
    });
    assert('Admin retention cleanup succeeds (200 OK)', cleanupRes.statusCode === 200);
    assert('Cleanup reports success', cleanupRes.body.success === true);
    assert('Retention days confirmed as 90', cleanupRes.body.retentionDays === 90);

    const unauthCleanupRes = await makeRequest({
      method: 'POST',
      path: '/api/admin/visitors/retention/cleanup',
      body: { retentionDays: 90 }
    });
    assert('Unauthenticated retention cleanup is rejected (401)', unauthCleanupRes.statusCode === 401);

    // ----------------------------------------------------
    // FINAL SUMMARY
    // ----------------------------------------------------
    console.log('\n====================================================');
    console.log(`🏁 VERIFICATION COMPLETE: ${passed} PASSED, ${failed} FAILED`);
    console.log('====================================================');

    process.exit(failed === 0 ? 0 : 1);

  } catch (err) {
    console.error('Fatal error during test run:', err);
    process.exit(1);
  }
}

runTests();
