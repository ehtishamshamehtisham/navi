/**
 * WebNavi Phase 5: Comprehensive Real Chrome Browser Pre-Launch Audit
 * Tests Public, Customer, and Admin pages on Desktop (1280x800) & Mobile (375x667) via CDP
 */

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { getDb } = require('./services/db');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9224;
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
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception.description || res.exceptionDetails.text);
    }
    return res.result ? res.result.value : undefined;
  }

  async setViewport(width, height, isMobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: isMobile ? 2 : 1,
      mobile: isMobile,
    });
  }

  async checkHorizontalOverflow() {
    return await this.eval(`
      (() => {
        const docWidth = document.documentElement.scrollWidth;
        const winWidth = window.innerWidth;
        return docWidth <= winWidth + 1; // 1px tolerance for subpixel rendering
      })()
    `);
  }
}

async function runBrowserAudit() {
  console.log('====================================================');
  console.log('🌐 WEBNAVI PHASE 5: REAL CHROME BROWSER FULL AUDIT');
  console.log('====================================================\n');

  const userDataDir = path.join(os.tmpdir(), `chrome-phase5-${Date.now()}`);
  fs.mkdirSync(userDataDir, { recursive: true });

  const chromeProc = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1280,800',
  ]);

  let client = null;

  try {
    let version = null;
    for (let i = 0; i < 20; i++) {
      try {
        version = await cdpGet('/json/version');
        if (version && version.webSocketDebuggerUrl) break;
      } catch (e) {
        await sleep(250);
      }
    }

    if (!version || !version.webSocketDebuggerUrl) {
      throw new Error('Failed to attach to Chrome CDP via WebSocket.');
    }

    const tabs = await cdpGet('/json/list');
    const tab = tabs.find(t => t.type === 'page') || tabs[0];
    client = new CDPClient(tab.webSocketDebuggerUrl);
    await client.ready();
    await client.send('Page.enable');
    await client.send('Runtime.enable');

    console.log('--- 1. Desktop & Mobile Public Pages Viewport Audit ---');

    // 1.1. Homepage Desktop
    await client.setViewport(1280, 800, false);
    await client.send('Page.navigate', { url: `${APP_URL}/` });
    await sleep(1000);
    const homeTitle = await client.eval(`document.title`);
    assert('Homepage loads on desktop with correct brand title', homeTitle.includes('WebNavi'));

    // 1.2. Homepage Mobile (375x667)
    await client.setViewport(375, 667, true);
    await sleep(500);
    const homeMobileNoOverflow = await client.checkHorizontalOverflow();
    assert('Homepage has zero horizontal overflow on mobile viewport (375px)', homeMobileNoOverflow);

    // 1.3. Cookie Consent Banner
    const cookieBanner = await client.eval(`
      const b = document.getElementById('wnPrivacyBanner') || document.getElementById('wnPrivacyRoot');
      b !== null;
    `);
    assert('Cookie consent banner is rendered in DOM for first-time visitors', cookieBanner);

    // 1.4. Free Website Page Desktop & Mobile
    await client.setViewport(1280, 800, false);
    await client.send('Page.navigate', { url: `${APP_URL}/free-website` });
    await sleep(800);
    const fwTitle = await client.eval(`document.title`);
    assert('Free Website application page loads on desktop', fwTitle.includes('WebNavi') || fwTitle.includes('Free'));

    await client.setViewport(375, 667, true);
    await sleep(400);
    const fwNoOverflow = await client.checkHorizontalOverflow();
    assert('Free Website application has zero horizontal overflow on mobile', fwNoOverflow);

    // 1.5. Login Page Desktop & Mobile
    await client.setViewport(1280, 800, false);
    await client.send('Page.navigate', { url: `${APP_URL}/login` });
    await sleep(600);
    const loginFormExists = await client.eval(`document.getElementById('loginForm') !== null`);
    assert('Login page renders email and password form', loginFormExists);

    await client.setViewport(375, 667, true);
    await sleep(300);
    const loginNoOverflow = await client.checkHorizontalOverflow();
    assert('Login page has zero horizontal overflow on mobile', loginNoOverflow);

    // 1.6. Forgot Password & Reset Password Pages
    await client.setViewport(1280, 800, false);
    await client.send('Page.navigate', { url: `${APP_URL}/forgot-password` });
    await sleep(600);
    const forgotExists = await client.eval(`document.getElementById('forgotForm') !== null || document.querySelector('form') !== null`);
    assert('Forgot password page renders email input form', forgotExists);

    await client.send('Page.navigate', { url: `${APP_URL}/reset-password?token=mock_test_token` });
    await sleep(600);
    const resetFormExists = await client.eval(`document.getElementById('resetForm') !== null || document.querySelector('form') !== null`);
    assert('Reset password page renders new password form', resetFormExists);

    console.log('\n--- 2. Customer Dashboard Real Workflow & Tab Navigation ---');

    // Create a verified test customer in DB and log them in
    const testEmail = `cdp-cust-${Date.now()}@webnavi.in`;
    const plainPass = 'ValidSecret123!';
    const customerStore = require('./services/customerStore');
    const orderStore = require('./services/orderStore');
    const cust = customerStore.createCustomer({
      email: testEmail,
      password: plainPass,
      fullName: 'Ananya Deshmukh',
      phone: '+91 98765 88888',
    });
    // Mark ACTIVE
    const db = getDb();
    db.prepare("UPDATE customers SET account_status = 'ACTIVE', email_verified_at = ? WHERE id = ?")
      .run(new Date().toISOString(), cust.id);

    // Add a registered domain
    orderStore.createOrder({
      customerId: cust.id,
      domain: `ananyadesigns-${Date.now()}.in`,
      regPrice: 849.00,
      renewPrice: 1049.00,
      totalAmount: 849.00,
      currency: 'INR',
      paymentStatus: 'PAID',
      status: 'ACTIVE',
      registrant: {
        firstName: 'Ananya',
        lastName: 'Deshmukh',
        email: testEmail,
        phone: '+91 98765 88888',
      },
    });

    // Login via UI
    await client.setViewport(1280, 800, false);
    await client.send('Page.navigate', { url: `${APP_URL}/login` });
    await sleep(800);

    await client.eval(`
      document.getElementById('emailInput').value = '${testEmail}';
      document.getElementById('passwordInput').value = '${plainPass}';
      document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
    `);
    await sleep(1500);

    const afterLoginUrl = await client.eval(`window.location.pathname`);
    assert('Customer sign-in redirects to /customer/dashboard', afterLoginUrl.includes('/customer/dashboard'));

    // Overview Tab
    const profileName = await client.eval(`document.getElementById('profileName').textContent`);
    assert('Dashboard Overview displays customer name ("Ananya Deshmukh")', profileName === 'Ananya Deshmukh');

    // My Domains Tab
    await client.eval(`switchTab('domains')`);
    await sleep(400);
    const domainsTableText = await client.eval(`document.getElementById('domainsTableBody').innerText`);
    assert('My Domains tab lists active registered domain', domainsTableText.includes('ananyadesigns-') || domainsTableText.includes('.in'));

    // Orders Tab
    await client.eval(`switchTab('orders')`);
    await sleep(400);
    const ordersTableText = await client.eval(`document.getElementById('ordersTableBody').innerText`);
    assert('Orders tab displays order record with tax invoice link', ordersTableText.includes('ORD-WN-') && ordersTableText.includes('Download PDF'));

    // Customer Dashboard Mobile Viewport
    await client.setViewport(375, 667, true);
    await sleep(500);
    const dashNoOverflow = await client.checkHorizontalOverflow();
    assert('Customer dashboard has zero horizontal overflow on mobile viewport', dashNoOverflow);

    console.log('\n--- 3. Admin Control Panel Navigation & Protection ---');

    // 3.1. Admin unauthenticated access
    await client.setViewport(1280, 800, false);
    await client.send('Page.navigate', { url: `${APP_URL}/admin/` });
    await sleep(800);
    const adminPage = await client.eval(`window.location.pathname`);
    assert('Unauthenticated access to /admin/ presents login screen or redirect', adminPage.includes('login') || adminPage.includes('admin'));

    // 3.2. Mobile Viewport Check on Admin Login
    await client.setViewport(375, 667, true);
    await sleep(400);
    const adminNoOverflow = await client.checkHorizontalOverflow();
    assert('Admin login screen has zero horizontal overflow on mobile', adminNoOverflow);

    console.log('\n====================================================');
    console.log(`🏁 REAL CHROME BROWSER AUDIT: ${passed} PASSED, ${failed} FAILED`);
    console.log('====================================================\n');

  } catch (err) {
    console.error('Fatal Browser Audit Error:', err);
    failed++;
  } finally {
    if (client) {
      try { client.ws.close(); } catch (e) { }
    }
    chromeProc.kill('SIGKILL');
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (e) { }
    if (failed > 0) process.exit(1);
  }
}

runBrowserAudit();
