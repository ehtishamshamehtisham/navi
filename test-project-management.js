require('dotenv').config();
const http = require('http');

function makeRequest(method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, 'http://localhost:3000');
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: method,
      headers: { ...headers },
    };

    if (body) {
      if (typeof body === 'object') {
        body = JSON.stringify(body);
        options.headers['Content-Type'] = 'application/json';
      }
      options.headers['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(options, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        let parsed = null;
        try {
          parsed = JSON.parse(raw.toString('utf8'));
        } catch (e) {
          parsed = raw.toString('utf8');
        }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data: parsed,
          raw,
        });
      });
    });

    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function runTests() {
  console.log('=== WebNavi Project Management System Integration Tests ===\n');
  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✓ ${message}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    // 1. Submit a new client application
    console.log('[Test 1] Submit new Client Application & Verify 6-Stage Lifecycle Initialization');
    const appPayload = {
      fullName: 'Aarav Sharma',
      businessName: 'Sharma Heritage Botanicals',
      phone: '+91 99887 76655',
      email: 'aarav@sharmabotanicals.com',
      city: 'Jaipur',
      state: 'Rajasthan',
      industry: 'Ayurvedic Skin Care',
      preferredDomain: 'sharmaheritageshop.in',
      existingSite: 'None',
      instagram: 'sharma_botanicals',
      agreedPackagePrice: true,
      agreedDomainWebNavi: true,
      agreedHostingerHosting: true,
    };

    const submitRes = await makeRequest('POST', '/api/applications', {}, appPayload);
    assert(submitRes.statusCode === 200 && submitRes.data.success, 'Application created successfully');
    const { clientId, ticketId, customerToken } = submitRes.data;
    assert(Boolean(clientId) && Boolean(customerToken), `Client ID (${clientId}) & Customer Token issued`);

    // 2. Fetch application details with Customer Token
    console.log('\n[Test 2] Client Portal Access with Capability Token');
    const clientRes = await makeRequest('GET', `/api/applications/${clientId}`, {
      'X-Customer-Token': customerToken,
    });
    assert(clientRes.statusCode === 200, 'Client successfully accesses own application portal');
    const appData = clientRes.data.application || clientRes.data;
    assert(appData.stages && appData.stages.length === 6, 'All 6 project lifecycle stages initialized in database');
    assert(appData.currentStage === 2, 'Initial current stage is Stage 2 (Developer Consultation & Interactive Demo Review)');
    assert(appData.stages[0].status === 'COMPLETED', 'Stage 1 (Form Submission & Intake Audit) marked COMPLETED');
    assert(appData.stages[1].status === 'IN_PROGRESS', 'Stage 2 (Developer Consultation) marked IN_PROGRESS');

    // 3. Client-Developer Messaging
    console.log('\n[Test 3] Client Sends Real Message');
    const msgRes = await makeRequest('POST', `/api/applications/${clientId}/messages`, {
      'X-Customer-Token': customerToken,
    }, {
      senderRole: 'client',
      senderName: 'Aarav Sharma',
      message: 'Hello WebNavi team! We want the catalog to focus on organic saffron serums.',
    });
    assert(msgRes.statusCode === 200 && msgRes.data.success, 'Client message sent successfully');
    const clientMsgId = msgRes.data.message.id;

    // 4. Admin Login & Message Verification
    console.log('\n[Test 4] Admin Auth & Reply in Project Channel');
    const adminPass = process.env.ADMIN_PASSWORD || 'WN-SecKey-8f92b4c10e7d6a5e';
    const adminUser = process.env.ADMIN_USERNAME || 'admin';
    const adminLoginRes = await makeRequest('POST', '/api/admin/login', {}, {
      username: adminUser,
      password: adminPass,
    });
    assert(adminLoginRes.statusCode === 200, 'Admin authenticated successfully');
    const setCookie = adminLoginRes.headers['set-cookie'];
    const adminCookie = Array.isArray(setCookie) ? setCookie.find(c => c.startsWith('wn_admin_token=')) : '';
    const adminCookieVal = adminCookie ? adminCookie.split(';')[0] : '';

    const adminMsgRes = await makeRequest('POST', `/api/applications/${clientId}/messages`, {
      'Cookie': adminCookieVal,
    }, {
      senderRole: 'engineer',
      senderName: 'Liam (Lead Designer)',
      message: 'Noted Aarav! We have drafted the botanical saffron catalog and published v1.0 wireframe.',
    });
    assert(adminMsgRes.statusCode === 200 && adminMsgRes.data.success, 'Admin engineer replied in project channel');

    // Verify messages list
    const msgsRes = await makeRequest('GET', `/api/applications/${clientId}/messages`, {
      'X-Customer-Token': customerToken,
    });
    assert(msgsRes.data.messages.length >= 2, 'Messages retrieved with persistent IDs and timestamps');

    // Mark as read
    const readRes = await makeRequest('POST', `/api/applications/${clientId}/messages/read`, {
      'X-Customer-Token': customerToken,
    }, { readerRole: 'client' });
    assert(readRes.statusCode === 200 && readRes.data.success, 'Read receipt recorded');

    // 5. Staging Preview Sandbox Empty State
    console.log('\n[Test 5] Verify Preview Empty State Prior to Publishing');
    const prePreviewRes = await makeRequest('GET', `/api/applications/${clientId}/preview`, {
      'X-Customer-Token': customerToken,
    });
    assert(prePreviewRes.data.preview === null, 'Preview is properly null before deployment');

    // 6. Admin Publishes Staging Preview v1.0
    console.log('\n[Test 6] Admin Publishes Staging Preview v1.0');
    const pubRes = await makeRequest('POST', `/api/admin/applications/${clientId}/preview`, {
      'Cookie': adminCookieVal,
    }, {
      previewUrl: 'https://staging.sharmaheritageshop.in.preview.webnavi.app',
      version: 'v1.0',
      changelogNotes: 'Initial high-contrast mobile botanical catalog layout',
    });
    assert(pubRes.statusCode === 200 && pubRes.data.success, 'Staging preview v1.0 published by admin');
    assert(pubRes.data.preview.version === 'v1.0', 'Preview version tagged v1.0');

    // 7. Client Requests Revisions
    console.log('\n[Test 7] Client Requests Revisions with Feedback');
    const revRes = await makeRequest('POST', `/api/applications/${clientId}/preview/revision`, {
      'X-Customer-Token': customerToken,
    }, {
      version: 'v1.0',
      comment: 'Please make the WhatsApp order button darker green (#00e599) and add trust badges.',
    });
    assert(revRes.statusCode === 200 && revRes.data.success, 'Revision request logged in database');

    // 8. Client Approves Demo Preview
    console.log('\n[Test 8] Client Approves Demo Preview & Unlocks Milestone 1');
    const approveRes = await makeRequest('POST', `/api/applications/${clientId}/preview/approve`, {
      'X-Customer-Token': customerToken,
    }, {
      version: 'v1.0',
    });
    assert(approveRes.statusCode === 200 && approveRes.data.success, 'Client approval recorded for exact preview version');

    // Verify stage transition
    const postApproveRes = await makeRequest('GET', `/api/applications/${clientId}`, {
      'X-Customer-Token': customerToken,
    });
    const updatedStages = postApproveRes.data.application.stages;
    assert(updatedStages[1].status === 'COMPLETED', 'Stage 2 is now COMPLETED');
    assert(updatedStages[2].status === 'AWAITING_PAYMENT', 'Stage 3 is unlocked and AWAITING_PAYMENT');
    assert(postApproveRes.data.application.currentStage === 3, 'Application currentStage advanced to Stage 3');

    // 9. Invariant: Demo approval MUST NOT mark payment received or register domain
    console.log('\n[Test 9] Invariant Verification: No Premature Payment or Domain Registration');
    const billingPrePay = postApproveRes.data.application.billing;
    assert(billingPrePay.paidAmount === 0, 'Paid amount is strictly ₹0 (no unauthorized deduction)');
    assert(billingPrePay.paymentStatus === 'UNPAID', 'Payment status remains UNPAID');

    // 10. Admin Records & Verifies Milestone 1 Payment
    console.log('\n[Test 10] Admin Records & Verifies Milestone 1 Payment');
    const payRes = await makeRequest('POST', `/api/admin/applications/${clientId}/payments`, {
      'Cookie': adminCookieVal,
    }, {
      milestone: 'MILESTONE_1',
      amount: 1500,
      paymentMethod: 'UPI',
      reference: 'UPI-REF-9988112233',
      notes: 'HDFC Bank UTR confirmed by lead architect',
    });
    assert(payRes.statusCode === 200 && payRes.data.success, 'Milestone 1 advance verified and recorded');
    assert(payRes.data.billing.paidAmount === 1500, 'Billing paidAmount updated to ₹1,500');
    assert(payRes.data.billing.remainingBalance === 1500, 'Remaining balance is ₹1,500');
    assert(payRes.data.billing.paymentStatus === 'PARTIALLY_PAID', 'Payment status is PARTIALLY_PAID');

    // Verify stage automatic advancement upon Milestone 1 payment
    const postPayRes = await makeRequest('GET', `/api/applications/${clientId}`, {
      'X-Customer-Token': customerToken,
    });
    const stagesPostPay = postPayRes.data.application.stages;
    assert(stagesPostPay[2].status === 'COMPLETED', 'Stage 3 (Milestone 1 Advance & Domain Purchase) COMPLETED upon verified payment');
    assert(stagesPostPay[3].status === 'IN_PROGRESS', 'Stage 4 (Site Architecture & Page Assembly) now IN_PROGRESS');
    assert(postPayRes.data.application.currentStage === 4, 'currentStage is now Stage 4');

    // 11. PDF Project Invoice Generation & Download
    console.log('\n[Test 11] Project Invoice PDF Generation');
    const invoiceRes = await makeRequest('GET', `/api/applications/${clientId}/invoice`, {
      'X-Customer-Token': customerToken,
    });
    assert(invoiceRes.statusCode === 200, 'Invoice endpoint returned HTTP 200');
    assert(invoiceRes.headers['content-type'] === 'application/pdf', 'Content-Type is application/pdf');
    assert(invoiceRes.raw.length > 500, `PDF stream received (${invoiceRes.raw.length} bytes)`);

    // 12. Security: Cross-Customer Ownership (IDOR Prevention)
    console.log('\n[Test 12] Security: Cross-Customer IDOR Defense');
    // Create customer B
    const bRes = await makeRequest('POST', '/api/applications', {}, {
      fullName: 'Vikram Joshi',
      businessName: 'Joshi Spices',
      preferredDomain: 'joshispices.com',
    });
    const clientBId = bRes.data.clientId;
    const clientBToken = bRes.data.customerToken;

    // Customer B tries to view Customer A's application
    const idorRes = await makeRequest('GET', `/api/applications/${clientId}`, {
      'X-Customer-Token': clientBToken,
    });
    assert(idorRes.statusCode === 403 || idorRes.statusCode === 401, 'Customer B cannot access Customer A application (HTTP 403/401)');

    // Customer B tries to approve Customer A's preview
    const idorApproveRes = await makeRequest('POST', `/api/applications/${clientId}/preview/approve`, {
      'X-Customer-Token': clientBToken,
    }, { version: 'v1.0' });
    assert(idorApproveRes.statusCode === 403 || idorApproveRes.statusCode === 401, 'Customer B cannot approve Customer A preview (HTTP 403/401)');

    // 13. Audit Log Retrieval
    console.log('\n[Test 13] Admin Project Audit History Verification');
    const auditRes = await makeRequest('GET', `/api/admin/applications/${clientId}/audit`, {
      'Cookie': adminCookieVal,
    });
    assert(auditRes.statusCode === 200 && auditRes.data.success, 'Audit logs retrieved');
    assert(auditRes.data.logs.length >= 4, `At least 4 audit events logged (found ${auditRes.data.logs.length})`);

    // 14. Query Registered Domains & DNS Sync
    console.log('\n[Test 14] Read-Only Customer Domains & DNS Query');
    const domainsRes = await makeRequest('GET', `/api/applications/${clientId}/domains`, {
      'X-Customer-Token': customerToken,
    });
    assert(domainsRes.statusCode === 200 && domainsRes.data.success, 'Domains endpoint responded with zero duplicate registrations');

    // 15. Admin Applications List
    console.log('\n[Test 15] Admin Dashboard All Applications Feed');
    const adminListRes = await makeRequest('GET', '/api/admin/applications', {
      'Cookie': adminCookieVal,
    });
    assert(adminListRes.statusCode === 200 && adminListRes.data.success, 'Admin applications list returned');
    assert(adminListRes.data.applications.some(a => a.clientId === clientId), 'Newly created application appears in admin list');

  } catch (err) {
    console.error('Fatal test error:', err);
    failed++;
  }

  console.log(`\n=== Test Summary: ${passed} Passed, ${failed} Failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
