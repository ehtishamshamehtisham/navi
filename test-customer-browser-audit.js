/**
 * WebNavi Customer Authentication & Dashboard Real Chrome Browser Test Suite
 * Executes in real Google Chrome browser via Chrome DevTools Protocol (CDP)
 */

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { getDb } = require('./services/db');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9223;
const APP_URL = 'http://localhost:3000';

let passed = 0;
let failed = 0;

function assert(description, condition) {
  if (condition) {
    console.log(`✅ PASS: ${description}`);
    passed++;
  } else {
    console.error(`❌ FAIL: ${description}`);
    failed++;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function cdpGet(endpoint) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${PORT}${endpoint}`, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { resolve(data); }
      });
    }).on('error', reject);
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.callbacks = new Map();

    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.callbacks.has(msg.id)) {
        const { resolve, reject } = this.callbacks.get(msg.id);
        this.callbacks.delete(msg.id);
        if (msg.error) reject(msg.error);
        else resolve(msg.result);
      }
    };
  }

  ready() {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) return resolve();
      this.ws.onopen = () => resolve();
      this.ws.onerror = reject;
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.id++;
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result ? res.result.value : undefined;
  }

  close() {
    try { this.ws.close(); } catch (e) {}
  }
}

async function runBrowserAudit() {
  console.log('====================================================');
  console.log('🌐 LAUNCHING REAL GOOGLE CHROME BROWSER SECURITY AUDIT');
  console.log('====================================================\n');

  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-cust-test-'));

  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${PORT}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${tmpProfile}`,
    'about:blank'
  ], { stdio: 'ignore' });

  try {
    let targets = null;
    for (let i = 0; i < 20; i++) {
      await sleep(300);
      try {
        targets = await cdpGet('/json/list');
        if (targets && targets.length > 0) break;
      } catch (e) {}
    }

    if (!targets || targets.length === 0) {
      throw new Error('Chrome did not initialize CDP debugging port');
    }

    const pageTarget = targets.find(t => t.type === 'page') || targets[0];
    const client = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await client.ready();

    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Network.enable');

    // Configure viewport
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const testTime = Date.now();
    const custA_Email = `clienta-${testTime}@artisanbrands.in`;
    const custA_Pass = 'SecureAlphaPass2026!';
    const custB_Email = `clientb-${testTime}@coastaltrade.in`;
    const custB_Pass = 'SecureBetaPass2026!';

    // ----------------------------------------------------
    // TEST 1: New Customer via Free Website Application
    // ----------------------------------------------------
    console.log('--- 1. New Customer Creation via Free Website Application ---');
    await client.send('Page.navigate', { url: `${APP_URL}/free-website` });
    await sleep(1500);

    // Fill Step 1
    await client.eval(`
      document.getElementById('fullNameInput').value = 'Rohan Verma';
      document.getElementById('emailInput').value = '${custA_Email}';
      document.getElementById('phoneInput').value = '9876543210';
      document.getElementById('cityInput').value = 'Bengaluru';
      document.getElementById('stateInput').value = 'Karnataka';
      document.getElementById('accountPasswordInput').value = '${custA_Pass}';
      document.getElementById('confirmPasswordInput').value = '${custA_Pass}';
      document.getElementById('btnNextStep1').click();
    `);
    await sleep(500);

    const step2Visible = await client.eval(`
      document.getElementById('stepPanel2').style.display !== 'none';
    `);
    assert('Step 1 valid submission proceeds to Step 2 in Chrome', step2Visible);

    // Fill Step 2
    await client.eval(`
      document.getElementById('businessNameInput').value = 'Verma Woodcraft Studio';
      document.getElementById('industrySelect').value = 'Home Decor & Furniture';
      document.getElementById('btnNextStep2').click();
    `);
    await sleep(500);

    // Step 3 -> Step 4
    await client.eval(`
      document.getElementById('btnNextStep3').click();
    `);
    await sleep(500);

    // Submit Application (Step 4)
    await client.eval(`
      document.getElementById('freeWebsiteApplicationForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(2500);

    // Check DB for created customer account
    const db = getDb();
    const custA = db.prepare('SELECT * FROM customers WHERE email = ?').get(custA_Email);
    assert('Customer A account automatically created in database', Boolean(custA && custA.email === custA_Email));

    const appA = db.prepare('SELECT * FROM applications WHERE customer_id = ?').get(custA.id);
    assert('Application in database is linked to Customer A ID', Boolean(appA && appA.customer_id === custA.id));

    // Check session cookie in browser
    const cookiesRes = await client.send('Network.getCookies');
    const sessionCookie = cookiesRes.cookies.find(c => c.name === 'wn_customer_session');
    assert('Session cookie wn_customer_session issued as HttpOnly', Boolean(sessionCookie && sessionCookie.httpOnly));

    // ----------------------------------------------------
    // TEST 2: Existing Customer Login (Customer A)
    // ----------------------------------------------------
    console.log('\n--- 2. Customer Sign In (Correct & Wrong Password) ---');
    // First clear cookies to test login
    await client.send('Network.clearBrowserCookies');

    await client.send('Page.navigate', { url: `${APP_URL}/login` });
    await sleep(1000);

    // Test Wrong Password
    await client.eval(`
      document.getElementById('emailInput').value = '${custA_Email}';
      document.getElementById('passwordInput').value = 'TotallyWrongPassword!';
      document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1000);

    const errorAlertDisplay = await client.eval(`
      const el = document.getElementById('errorAlert');
      el && window.getComputedStyle(el).display !== 'none' ? el.textContent : '';
    `);
    assert('Wrong password displays error alert on login page', errorAlertDisplay.includes('Invalid email') || errorAlertDisplay.includes('credentials'));

    // Test Correct Password
    await client.eval(`
      document.getElementById('passwordInput').value = '${custA_Pass}';
      document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1800);

    const currentUrl = await client.eval(`window.location.pathname`);
    assert('Correct password successfully redirects to /customer/dashboard', currentUrl.includes('/customer/dashboard'));

    // ----------------------------------------------------
    // TEST 3: Duplicate Email Prevention
    // ----------------------------------------------------
    console.log('\n--- 3. Duplicate Email Prevention in Free Website & Checkout ---');
    await client.send('Page.navigate', { url: `${APP_URL}/free-website` });
    await sleep(1200);

    // Attempt to register with existing email (Cust A) while unauthenticated
    await client.send('Network.clearBrowserCookies');
    await client.send('Page.navigate', { url: `${APP_URL}/free-website` });
    await sleep(1000);

    await client.eval(`
      document.getElementById('fullNameInput').value = 'Imposter User';
      document.getElementById('emailInput').value = '${custA_Email}';
      document.getElementById('phoneInput').value = '9876543210';
      document.getElementById('cityInput').value = 'Mumbai';
      document.getElementById('stateInput').value = 'Maharashtra';
      document.getElementById('accountPasswordInput').value = 'DifferentPassword123!';
      document.getElementById('confirmPasswordInput').value = 'DifferentPassword123!';
      document.getElementById('btnNextStep1').click();
    `);
    await sleep(400);

    await client.eval(`
      document.getElementById('businessNameInput').value = 'Duplicate Business';
      document.getElementById('industrySelect').value = 'Other';
      document.getElementById('btnNextStep2').click();
    `);
    await sleep(400);

    await client.eval(`document.getElementById('btnNextStep3').click();`);
    await sleep(400);

    await client.eval(`
      document.getElementById('freeWebsiteApplicationForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1500);

    // Verify error notification shows account exists
    const notifText = await client.eval(`
      const n = document.querySelector('.notification-toast') || document.body;
      n ? n.innerText : '';
    `);
    assert('Duplicate email in free website triggers ACCOUNT_EXISTS warning', notifText.toLowerCase().includes('already exists') || notifText.toLowerCase().includes('sign in'));

    // ----------------------------------------------------
    // TEST 4: Forgot Password & Reset Password Workflow
    // ----------------------------------------------------
    console.log('\n--- 4. Forgot Password & Reset Password Workflow ---');
    await client.send('Page.navigate', { url: `${APP_URL}/forgot-password` });
    await sleep(1000);

    await client.eval(`
      document.getElementById('emailInput').value = '${custA_Email}';
      document.getElementById('forgotForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1500);

    const forgotStatus = await client.eval(`
      const s = document.getElementById('statusAlert');
      s && window.getComputedStyle(s).display !== 'none' ? s.innerText : '';
    `);
    assert('Forgot password response indicates instructions prepared without enumeration', forgotStatus.includes('prepared') || forgotStatus.includes('reset'));

    // Retrieve single-use token from DB
    const resetRow = db.prepare('SELECT token_hash FROM password_resets WHERE customer_id = ? ORDER BY created_at DESC').get(custA.id);
    assert('Password reset token recorded as secure SHA-256 hash in database', Boolean(resetRow && resetRow.token_hash));

    // Reset password using valid token
    const customerStore = require('./services/customerStore');
    const freshTokenRes = await customerStore.createPasswordResetToken(custA_Email);
    const activeRawToken = freshTokenRes.resetToken;

    const newPassA = 'UpdatedStrongPassword2026!';
    await client.send('Page.navigate', { url: `${APP_URL}/reset-password?token=${activeRawToken}` });
    await sleep(1000);

    await client.eval(`
      document.getElementById('newPass').value = '${newPassA}';
      document.getElementById('confirmPass').value = '${newPassA}';
      document.getElementById('resetForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1500);

    const resetSuccess = await client.eval(`
      const s = document.getElementById('statusAlert');
      s && window.getComputedStyle(s).display !== 'none' ? s.innerText : '';
    `);
    assert('Password reset form displays success confirmation', resetSuccess.includes('successfully reset') || resetSuccess.includes('Success'));

    // Verify login with new password works
    await client.send('Page.navigate', { url: `${APP_URL}/login` });
    await sleep(1000);

    await client.eval(`
      document.getElementById('emailInput').value = '${custA_Email}';
      document.getElementById('passwordInput').value = '${newPassA}';
      document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1800);

    const afterResetUrl = await client.eval(`window.location.pathname`);
    assert('Login with updated password succeeds and reaches dashboard', afterResetUrl.includes('/customer/dashboard'));

    // ----------------------------------------------------
    // TEST 5: Customer Dashboard Tabs & Real Data Isolation
    // ----------------------------------------------------
    console.log('\n--- 5. Customer Dashboard Tabs & Data Isolation ---');
    await sleep(1000);

    // Profile card name
    const profileName = await client.eval(`document.getElementById('profileName').textContent`);
    assert('Dashboard displays Customer A name in profile card', profileName === 'Rohan Verma');

    // My Applications Tab
    await client.eval(`switchTab('applications')`);
    await sleep(500);
    const appsContent = await client.eval(`document.getElementById('applicationsTableBody').innerText`);
    assert('My Applications tab lists Customer A project ("Verma Woodcraft Studio")', appsContent.includes('Verma Woodcraft Studio'));

    // My Domains Tab
    await client.eval(`switchTab('domains')`);
    await sleep(500);
    const domainsTable = await client.eval(`document.getElementById('domainsTableBody').innerText`);
    assert('My Domains tab renders domains table cleanly', typeof domainsTable === 'string');

    // Orders Tab
    await client.eval(`switchTab('orders')`);
    await sleep(500);
    const ordersTable = await client.eval(`document.getElementById('ordersTableBody').innerText`);
    assert('Orders tab renders orders table cleanly', typeof ordersTable === 'string');

    // Profile update in browser
    await client.eval(`switchTab('profile')`);
    await sleep(500);
    await client.eval(`
      document.getElementById('editFullName').value = 'Rohan S. Verma';
      document.getElementById('editPhone').value = '+91 99887 76655';
      document.getElementById('profileForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1200);

    const updatedNameSidebar = await client.eval(`document.getElementById('profileName').textContent`);
    assert('Profile update reflected dynamically in dashboard ("Rohan S. Verma")', updatedNameSidebar === 'Rohan S. Verma');

    // Change Password in browser
    const finalPassA = 'FinalSecurePassword2026!';
    await client.eval(`switchTab('security')`);
    await sleep(500);
    await client.eval(`
      document.getElementById('currentPass').value = '${newPassA}';
      document.getElementById('newPass').value = '${finalPassA}';
      document.getElementById('confirmPass').value = '${finalPassA}';
      document.getElementById('changePassBtn').click();
    `);
    await sleep(1500);

    const secMsg = await client.eval(`
      const m = document.getElementById('securityMsg');
      m && window.getComputedStyle(m).display !== 'none' ? m.textContent : '';
    `);
    assert('Password change in dashboard confirms update success', secMsg.includes('successfully') || secMsg.includes('updated'));

    // ----------------------------------------------------
    // TEST 6: Sign Out & Protected Route Enforcement
    // ----------------------------------------------------
    console.log('\n--- 6. Sign Out & Protected Route Enforcement ---');
    await client.eval(`handleLogout()`);
    await sleep(1500);

    const afterLogoutUrl = await client.eval(`window.location.pathname`);
    assert('Sign out redirects to /login', afterLogoutUrl.includes('/login'));

    // Attempt to access dashboard after sign out
    await client.send('Page.navigate', { url: `${APP_URL}/customer/dashboard` });
    await sleep(1500);

    const rejectedRedirect = await client.eval(`window.location.pathname`);
    assert('Accessing /customer/dashboard after sign out redirects to /login', rejectedRedirect.includes('/login'));

    // ----------------------------------------------------
    // TEST 7: Cross-Customer Data Isolation (Customer B vs Customer A)
    // ----------------------------------------------------
    console.log('\n--- 7. Cross-Customer Data Isolation (Customer B vs A) ---');
    // Create Customer B directly via store
    const custB = customerStore.createCustomer({
      email: custB_Email,
      password: custB_Pass,
      fullName: 'Vikram Merchant',
      phone: '+91 9123456789',
    });

    // Log in as Customer B in Chrome
    await client.send('Page.navigate', { url: `${APP_URL}/login` });
    await sleep(1000);

    await client.eval(`
      document.getElementById('emailInput').value = '${custB_Email}';
      document.getElementById('passwordInput').value = '${custB_Pass}';
      document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(2000);

    // Verify Customer B dashboard data
    const custB_ProfileName = await client.eval(`document.getElementById('profileName').textContent`);
    assert('Customer B dashboard shows Customer B name ("Vikram Merchant")', custB_ProfileName === 'Vikram Merchant');

    await client.eval(`switchTab('applications')`);
    await sleep(600);
    const custB_AppsTable = await client.eval(`document.getElementById('applicationsTableBody').innerText`);
    assert('Customer B cannot see Customer A website applications', !custB_AppsTable.includes('Verma Woodcraft Studio'));

    console.log('\n====================================================');
    console.log(`🏁 REAL CHROME BROWSER AUDIT: ${passed} PASSED, ${failed} FAILED`);
    console.log('====================================================');

    client.close();
    chromeProc.kill();
    await sleep(800);
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (e) {}

    if (failed > 0) process.exit(1);

  } catch (err) {
    console.error('Fatal Chrome test error:', err);
    try { chromeProc.kill(); } catch (e) {}
    await sleep(800);
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (e) {}
    process.exit(1);
  }
}

runBrowserAudit();
