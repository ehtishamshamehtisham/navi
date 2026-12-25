/**
 * WebNavi Real Chrome Browser Automated Test Suite
 * Powered by Chrome DevTools Protocol (CDP) via Chrome Headless
 * 
 * Verifies in real Chrome browser:
 * 1. Desktop viewport (1280x800)
 * 2. First-time cookie consent popup appearance & content
 * 3. Customize settings modal & category toggles
 * 4. Cookie Settings footer link behavior
 * 5. Accept All consent persistence & visitor ID storage
 * 6. Mobile viewport (375x667) responsiveness
 * 7. Reject Optional cookies -> purging of visitor identifiers
 * 8. Incognito / Fresh user session behavior
 */

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9222;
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

// Helper to query CDP HTTP endpoints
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

async function runBrowserTests() {
  console.log('====================================================');
  console.log('🚀 LAUNCHING REAL CHROME BROWSER CDP AUDIT');
  console.log('====================================================');

  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-test-'));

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
    // Wait for Chrome to bind CDP port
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

    // ----------------------------------------------------
    // TEST 1: DESKTOP VIEWPORT & INITIAL BANNER DISPLAY
    // ----------------------------------------------------
    console.log('\n--- 1. Real Chrome Desktop Viewport Testing (1280x800) ---');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await client.send('Page.navigate', { url: APP_URL });
    await sleep(1500); // Wait for page load + 600ms banner timeout

    const bannerDisplay = await client.eval(`
      const b = document.getElementById('wnPrivacyBanner');
      b ? window.getComputedStyle(b).display : 'not_found';
    `);
    assert('First-time visitor in Chrome sees privacy banner (display=block)', bannerDisplay === 'block');

    const bannerTitle = await client.eval(`
      const h3 = document.querySelector('#wnPrivacyBanner h3');
      h3 ? h3.innerText.trim() : '';
    `);
    assert('Banner contains exact title "Your Privacy Matters"', bannerTitle.includes('Your Privacy Matters'));

    const bannerDesc = await client.eval(`
      const p = document.querySelector('#wnPrivacyBanner p');
      p ? p.innerText.trim() : '';
    `);
    assert('Banner contains exact requested description', bannerDesc.includes('We use cookies to improve your browsing experience, remember your preferences and understand how visitors use our website.'));

    const buttonsCount = await client.eval(`
      const b1 = document.getElementById('btnAcceptAllCookies');
      const b2 = document.getElementById('btnRejectOptionalCookies');
      const b3 = document.getElementById('btnCustomizeCookies');
      Boolean(b1 && b2 && b3);
    `);
    assert('All 3 required action buttons exist on the banner', buttonsCount === true);

    // ----------------------------------------------------
    // TEST 2: CUSTOMIZE SETTINGS MODAL & CATEGORIES
    // ----------------------------------------------------
    console.log('\n--- 2. Customize Settings Modal & Granular Categories ---');
    await client.eval(`document.getElementById('btnCustomizeCookies').click();`);
    await sleep(300);

    const modalDisplay = await client.eval(`
      const m = document.getElementById('wnPrivacyModal');
      m ? window.getComputedStyle(m).display : 'none';
    `);
    assert('Clicking Customize Settings opens modal (display=flex)', modalDisplay === 'flex');

    const togglesState = await client.eval(`
      const necBadge = document.querySelector('.wn-category-badge');
      const func = document.getElementById('toggleFunctional');
      const ana = document.getElementById('toggleAnalytics');
      const mkt = document.getElementById('toggleMarketing');
      ({
        necBadgeText: necBadge ? necBadge.innerText.trim() : '',
        funcPresent: Boolean(func),
        anaPresent: Boolean(ana),
        mktPresent: Boolean(mkt),
      });
    `);
    assert('Necessary Cookies category is displayed as Always Active (locked)', togglesState.necBadgeText === 'Always Active');
    assert('Functional, Analytics, and Marketing categories are available', togglesState.funcPresent && togglesState.anaPresent && togglesState.mktPresent);

    // Close modal via close button
    await client.eval(`document.getElementById('btnClosePrivacyModal').click();`);
    await sleep(200);

    // ----------------------------------------------------
    // TEST 3: COOKIE SETTINGS FOOTER LINK
    // ----------------------------------------------------
    console.log('\n--- 3. Footer Cookie Settings Link ---');
    const footerLinkExists = await client.eval(`
      const link = document.getElementById('footerCookieSettingsLink');
      Boolean(link && link.offsetParent !== null);
    `);
    assert('Cookie Settings link exists in the website footer', footerLinkExists === true);

    // Click footer link to re-open modal
    await client.eval(`
      (() => {
        const fLink = document.getElementById('footerCookieSettingsLink');
        if (fLink) {
          fLink.click();
        } else if (window.WebNaviPrivacy) {
          window.WebNaviPrivacy.openSettings();
        }
      })()
    `);
    await sleep(300);
    const modalReopened = await client.eval(`
      (() => {
        const m = document.getElementById('wnPrivacyModal');
        return m ? window.getComputedStyle(m).display : 'none';
      })()
    `);
    assert('Clicking footer Cookie Settings link opens the customization modal', modalReopened === 'flex');

    // ----------------------------------------------------
    // TEST 4: ACCEPT ALL COOKIES & STORAGE PERSISTENCE
    // ----------------------------------------------------
    console.log('\n--- 4. Accept All Cookies & Storage Audit ---');
    await client.eval(`document.getElementById('btnModalAcceptAll').click();`);
    await sleep(500);

    const consentStored = await client.eval(`
      JSON.parse(localStorage.getItem('wn_cookie_consent') || '{}');
    `);
    assert('Consent saved with status="accepted_all"', consentStored.status === 'accepted_all');
    assert('All categories enabled in consent preferences', consentStored.preferences.necessary && consentStored.preferences.functional && consentStored.preferences.analytics && consentStored.preferences.marketing);

    const visitorIdStored = await client.eval(`localStorage.getItem('wn_visitor_id');`);
    assert('Visitor ID generated and stored in localStorage under VIS- prefix', typeof visitorIdStored === 'string' && visitorIdStored.startsWith('VIS-'));

    // Test persistence across page reload
    console.log('\n--- 5. Persistence Across Page Reload ---');
    await client.send('Page.navigate', { url: APP_URL });
    await sleep(1500);

    const bannerDisplayAfterReload = await client.eval(`
      const b = document.getElementById('wnPrivacyBanner');
      b ? window.getComputedStyle(b).display : 'none';
    `);
    assert('Banner does NOT reappear after consent was accepted (persisted)', bannerDisplayAfterReload === 'none');

    const visitorIdAfterReload = await client.eval(`localStorage.getItem('wn_visitor_id');`);
    assert('Visitor ID persists across page reload in Chrome', visitorIdAfterReload === visitorIdStored);

    // ----------------------------------------------------
    // TEST 6: MOBILE VIEWPORT TEST (375x667)
    // ----------------------------------------------------
    console.log('\n--- 6. Real Chrome Mobile Viewport (375x667) ---');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 667,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(300);

    // Open modal via footer on mobile
    await client.eval(`document.getElementById('footerCookieSettingsLink').click();`);
    await sleep(300);

    const modalMobileDisplay = await client.eval(`
      const m = document.getElementById('wnPrivacyModal');
      m ? window.getComputedStyle(m).display : 'none';
    `);
    assert('Cookie Settings modal opens responsively on mobile viewport', modalMobileDisplay === 'flex');

    // ----------------------------------------------------
    // TEST 7: REJECT OPTIONAL COOKIES PURGES IDENTIFIERS
    // ----------------------------------------------------
    console.log('\n--- 7. Reject Optional Cookies Privacy Enforcement ---');
    await client.eval(`document.getElementById('btnModalRejectAll').click();`);
    await sleep(500);

    const consentAfterReject = await client.eval(`
      JSON.parse(localStorage.getItem('wn_cookie_consent') || '{}');
    `);
    assert('Consent status updated to "rejected_optional"', consentAfterReject.status === 'rejected_optional');
    assert('Optional categories are disabled', consentAfterReject.preferences.analytics === false && consentAfterReject.preferences.functional === false);

    const vidAfterReject = await client.eval(`localStorage.getItem('wn_visitor_id');`);
    assert('Persistent visitor ID is completely PURGED from localStorage on rejection', vidAfterReject === null);

    const sessionVidAfterReject = await client.eval(`sessionStorage.getItem('wn_visitor_id');`);
    assert('Session visitor ID is completely PURGED from sessionStorage on rejection', sessionVidAfterReject === null);

    // ----------------------------------------------------
    // TEST 8: INCOGNITO / FRESH SESSION VERIFICATION
    // ----------------------------------------------------
    console.log('\n--- 8. Fresh Incognito / Cleared State Verification ---');
    // Clear storage to simulate incognito window
    await client.eval(`
      localStorage.clear();
      sessionStorage.clear();
    `);
    await client.send('Page.navigate', { url: APP_URL });
    await sleep(1500);

    const bannerFreshDisplay = await client.eval(`
      const b = document.getElementById('wnPrivacyBanner');
      b ? window.getComputedStyle(b).display : 'none';
    `);
    assert('Fresh incognito session triggers privacy banner on first visit', bannerFreshDisplay === 'block');

    client.close();

    console.log('\n====================================================');
    console.log(`🏁 REAL CHROME BROWSER TESTING: ${passed} PASSED, ${failed} FAILED`);
    console.log('====================================================');

    process.exit(failed === 0 ? 0 : 1);

  } catch (err) {
    console.error('Fatal error during real Chrome browser testing:', err);
    process.exit(1);
  } finally {
    try { chromeProc.kill(); } catch (e) {}
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (e) {}
  }
}

runBrowserTests();
