/**
 * WebNavi — Resend Configuration Readiness Check Test Suite
 * 
 * Verifies that replacing ONLY `EMAIL_FROM` and `APP_BASE_URL` in `.env`
 * is 100% sufficient to enable live production email delivery with zero source code edits.
 */

require('dotenv').config();
const assert = require('assert');
const emailService = require('./services/emailService');
const emailTemplates = require('./services/emailTemplates');

async function runReadinessAudit() {
  console.log('===============================================================');
  console.log('WebNavi: Resend Configuration Readiness Audit');
  console.log('===============================================================\n');

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`• ${name}... ✓ PASSED`);
      passed++;
    } catch (err) {
      console.error(`• ${name}... ✗ FAILED:`, err.message);
      failed++;
    }
  }

  // Backup original env vars
  const origEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    APP_BASE_URL: process.env.APP_BASE_URL,
    NODE_ENV: process.env.NODE_ENV,
  };

  try {
    // 1. Current Environment Audit
    await test('1. Current environment settings are read dynamically from process.env', async () => {
      assert.strictEqual(typeof emailService.getApiKey(), 'string');
      assert(emailService.getApiKey().startsWith('re_'), 'API key should start with re_');
      assert.strictEqual(emailService.getFromAddress(), 'WebNavi <onboarding@resend.dev>');
      assert.strictEqual(emailService.getBaseUrl(), 'http://localhost:3000');
    });

    // 2. Development readiness
    await test('2. Current dev configuration is ready for development but flags production issues', async () => {
      process.env.NODE_ENV = 'development';
      const status = emailService.getProviderStatus();
      assert.strictEqual(status.provider, 'resend');
      assert.strictEqual(status.configured, true);
      assert.strictEqual(status.validKeyFormat, true);
      assert.strictEqual(status.mode, 'live');
      assert.strictEqual(status.isCustomDomain, false);
      assert.strictEqual(status.readyForDevelopment, true);
      assert.strictEqual(status.readyForProduction, false);
    });

    // 3. Production readiness simulation (when user updates .env only)
    await test('3. Simulating production .env update yields readyForProduction=true with ZERO source code changes', async () => {
      // Simulate user editing .env only:
      process.env.EMAIL_FROM = 'WebNavi <noreply@webnavi.in>';
      process.env.APP_BASE_URL = 'https://webnavi.in';
      process.env.NODE_ENV = 'production';

      const status = emailService.getProviderStatus();
      assert.strictEqual(status.readyForProduction, true, 'Should be ready for production');
      assert.strictEqual(status.isCustomDomain, true, 'Domain should be identified as custom');
      assert.strictEqual(status.senderDomain, 'webnavi.in');
      assert.strictEqual(status.baseUrlIsHttps, true);
      assert.strictEqual(status.issues.length, 0, 'Should have zero issues');
    });

    // 4. Verification link generation uses dynamic APP_BASE_URL
    await test('4. sendVerificationEmail dynamically generates HTTPS production link', async () => {
      process.env.APP_BASE_URL = 'https://webnavi.in';
      process.env.EMAIL_FROM = 'WebNavi <noreply@webnavi.in>';

      let capturedEmail = null;
      const originalSend = emailService.sendEmail;
      emailService.sendEmail = async (payload) => {
        capturedEmail = payload;
        return { success: true, id: 'mock-msg-1', simulated: true };
      };

      try {
        await emailService.sendVerificationEmail(
          { fullName: 'Priya Sharma', email: 'priya@example.com' },
          'test_token_abc123'
        );

        assert(capturedEmail, 'sendEmail should have been called');
        assert.strictEqual(capturedEmail.to, 'priya@example.com');
        assert(capturedEmail.html.includes('https://webnavi.in/verify-email?token=test_token_abc123'));
        assert(capturedEmail.text.includes('https://webnavi.in/verify-email?token=test_token_abc123'));
        assert(!capturedEmail.html.includes('localhost'), 'Must not contain localhost');
      } finally {
        emailService.sendEmail = originalSend;
      }
    });

    // 5. Password reset link generation uses dynamic APP_BASE_URL
    await test('5. sendPasswordResetEmail dynamically generates HTTPS production link', async () => {
      process.env.APP_BASE_URL = 'https://webnavi.in';
      process.env.EMAIL_FROM = 'WebNavi <noreply@webnavi.in>';

      let capturedEmail = null;
      const originalSend = emailService.sendEmail;
      emailService.sendEmail = async (payload) => {
        capturedEmail = payload;
        return { success: true, id: 'mock-msg-2', simulated: true };
      };

      try {
        await emailService.sendPasswordResetEmail(
          { fullName: 'Rahul Verma', email: 'rahul@example.com' },
          'reset_token_xyz789'
        );

        assert(capturedEmail, 'sendEmail should have been called');
        assert.strictEqual(capturedEmail.to, 'rahul@example.com');
        assert(capturedEmail.html.includes('https://webnavi.in/reset-password?token=reset_token_xyz789'));
        assert(capturedEmail.text.includes('https://webnavi.in/reset-password?token=reset_token_xyz789'));
        assert(!capturedEmail.html.includes('localhost'), 'Must not contain localhost');
      } finally {
        emailService.sendEmail = originalSend;
      }
    });

    // 6. Domain order confirmation link generation uses dynamic APP_BASE_URL
    await test('6. sendOrderConfirmationEmail dynamically generates invoice & dashboard links', async () => {
      process.env.APP_BASE_URL = 'https://webnavi.in';
      process.env.EMAIL_FROM = 'WebNavi <noreply@webnavi.in>';

      let capturedEmail = null;
      const originalSend = emailService.sendEmail;
      emailService.sendEmail = async (payload) => {
        capturedEmail = payload;
        return { success: true, id: 'mock-msg-3', simulated: true };
      };

      try {
        await emailService.sendOrderConfirmationEmail(
          { fullName: 'Amit Patel', email: 'amit@example.com' },
          { orderId: 'ORD-TEST-100', domain: 'quickbrand.in', totalAmount: 899, currency: 'INR' }
        );

        assert(capturedEmail, 'sendEmail should have been called');
        assert.strictEqual(capturedEmail.to, 'amit@example.com');
        assert(capturedEmail.html.includes('https://webnavi.in/api/orders/ORD-TEST-100/invoice'));
        assert(capturedEmail.text.includes('https://webnavi.in/customer/dashboard'));
        assert(!capturedEmail.html.includes('localhost'), 'Must not contain localhost');
      } finally {
        emailService.sendEmail = originalSend;
      }
    });

    // 7. Free website application link generation uses dynamic APP_BASE_URL
    await test('7. sendApplicationConfirmationEmail dynamically generates application portal link', async () => {
      process.env.APP_BASE_URL = 'https://webnavi.in';
      process.env.EMAIL_FROM = 'WebNavi <noreply@webnavi.in>';

      let capturedEmail = null;
      const originalSend = emailService.sendEmail;
      emailService.sendEmail = async (payload) => {
        capturedEmail = payload;
        return { success: true, id: 'mock-msg-4', simulated: true };
      };

      try {
        await emailService.sendApplicationConfirmationEmail(
          { fullName: 'Kavita Roy', email: 'kavita@example.com' },
          { clientId: 'CLI-KAVITA-99', ticketId: 'TKT-888', businessName: 'Roy Florals' }
        );

        assert(capturedEmail, 'sendEmail should have been called');
        assert.strictEqual(capturedEmail.to, 'kavita@example.com');
        assert(capturedEmail.html.includes('https://webnavi.in/application/CLI-KAVITA-99'));
        assert(capturedEmail.text.includes('https://webnavi.in/application/CLI-KAVITA-99'));
        assert(!capturedEmail.html.includes('localhost'), 'Must not contain localhost');
      } finally {
        emailService.sendEmail = originalSend;
      }
    });

    // 8. Protection against unhandled failures & safe error reporting
    await test('8. Missing API key in production mode explicitly fails with MISSING_API_KEY and never simulates delivery', async () => {
      process.env.RESEND_API_KEY = '';
      process.env.NODE_ENV = 'production';

      const result = await emailService.sendEmail({
        to: 'test@example.com',
        subject: 'Prod Test',
        html: '<p>Test</p>',
        text: 'Test',
      });

      assert.strictEqual(result.success, false);
      assert.strictEqual(result.code, 'MISSING_API_KEY');
      assert.strictEqual(result.simulated, false);
    });

    // 9. Startup readiness logging runs safely without secrets
    await test('9. logStartupReadiness executes safely without throwing or leaking API key', async () => {
      process.env.RESEND_API_KEY = origEnv.RESEND_API_KEY;
      process.env.NODE_ENV = 'development';

      let loggedOutput = '';
      const origLog = console.log;
      console.log = (...args) => {
        loggedOutput += args.join(' ');
      };

      try {
        emailService.logStartupReadiness();
        assert(loggedOutput.includes('[Email Service] Provider: Resend'));
        assert(loggedOutput.includes('Key Configured: Yes (re_...)'));
        assert(!loggedOutput.includes(origEnv.RESEND_API_KEY), 'Must never leak raw API key!');
      } finally {
        console.log = origLog;
      }
    });

  } finally {
    // Restore original env vars
    process.env.RESEND_API_KEY = origEnv.RESEND_API_KEY;
    process.env.EMAIL_FROM = origEnv.EMAIL_FROM;
    process.env.APP_BASE_URL = origEnv.APP_BASE_URL;
    process.env.NODE_ENV = origEnv.NODE_ENV;
  }

  console.log('\n===============================================================');
  console.log(`Audit Results: ${passed} passed, ${failed} failed`);
  console.log('===============================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runReadinessAudit();
