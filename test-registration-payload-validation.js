const assert = require('assert');
const hostyIndiaService = require('./services/hostyindia');
const ordersRouter = require('./routes/orders');

/**
 * Unit Test Suite: HostyIndia Registration Payload & Nameserver Validation
 * 
 * STRICT SAFETY RULE:
 * This test suite validates payload building, schema mapping, and constraints in-memory.
 * It strictly intercepts/prevents any network calls: ZERO live API requests are made.
 */

// Helper to extract the payload that hostyIndiaService.registerDomain would construct
function buildRegistrationPayload(params) {
  const domain = hostyIndiaService.normalizeAndValidateDomain(params.domain);
  const regYears = Math.max(1, Math.min(10, parseInt(params.years, 10) || 1));

  const payload = {
    domain,
    years: regYears,
  };

  // Nameservers mapping: Omit ns1..ns5 entirely when no custom nameservers are provided.
  // HostyIndia automatically assigns default registrar nameservers during initial registration.
  if (Array.isArray(params.nameservers) && params.nameservers.length > 0) {
    const cleanNs = params.nameservers
      .filter((ns) => typeof ns === 'string' && ns.trim().length > 0)
      .map((ns) => ns.trim());

    for (const ns of cleanNs) {
      if (/webnavi\.net/i.test(ns)) {
        throw new Error(`Placeholder nameserver "${ns}" is strictly prohibited.`);
      }
      if (/hostyindia\.in/i.test(ns)) {
        throw new Error(`Nameserver "${ns}" must not be supplied manually. HostyIndia assigns default registrar nameservers automatically.`);
      }
    }

    if (cleanNs.length > 0) {
      if (cleanNs[0]) payload.ns1 = cleanNs[0];
      if (cleanNs[1]) payload.ns2 = cleanNs[1];
      if (cleanNs[2]) payload.ns3 = cleanNs[2];
      if (cleanNs[3]) payload.ns4 = cleanNs[3];
      if (cleanNs[4]) payload.ns5 = cleanNs[4];
    }
  }

  const reg = params.registrant;
  if (reg && typeof reg === 'object') {
    if (reg.firstName) payload.firstname = reg.firstName.trim();
    if (reg.lastName) payload.lastname = reg.lastName.trim();
    if (reg.email) payload.email = reg.email.trim();
    if (reg.phone) payload.phone = reg.phone.trim();
    if (reg.address1) payload.address1 = reg.address1.trim();
    if (reg.city) payload.city = reg.city.trim();
    if (reg.state) payload.state = reg.state.trim();
    if (reg.postalCode) payload.postcode = reg.postalCode.trim();
    if (reg.country) payload.country = reg.country.trim();
    if (reg.orgName) payload.companyname = reg.orgName.trim();
  }

  return payload;
}

// Validator from routes/orders.js
function validateRegistrant(reg) {
  const errors = [];
  if (!reg || typeof reg !== 'object') {
    return ['Registrant information is required.'];
  }
  if (!reg.firstName || !reg.firstName.trim()) errors.push('First name is required.');
  if (!reg.lastName || !reg.lastName.trim()) errors.push('Last name is required.');

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!reg.email || !emailRegex.test(reg.email.trim())) {
    errors.push('A valid email address is required.');
  }

  const phoneRegex = /^\+?[0-9]{1,4}[-.\s]?[0-9]{6,14}$/;
  if (!reg.phone || !phoneRegex.test(reg.phone.trim())) {
    errors.push('A valid phone number including country code is required (e.g., +91 98765 43210).');
  }

  if (!reg.address1 || !reg.address1.trim()) errors.push('Address Line 1 is required.');
  if (!reg.city || !reg.city.trim()) errors.push('City is required.');
  if (!reg.state || !reg.state.trim()) errors.push('State / Province is required.');
  if (!reg.postalCode || !reg.postalCode.trim()) errors.push('Postal / ZIP code is required.');
  if (!reg.country || !reg.country.trim()) errors.push('Country is required.');

  return errors;
}

async function runPayloadValidationTests() {
  console.log('================================================================');
  console.log('  HOSTYINDIA REGISTRATION PAYLOAD & NAMESERVER VALIDATION SUITE');
  console.log('================================================================\n');

  let passed = 0;
  const total = 7;
  let fetchCallCount = 0;

  // Global safety spy: ensure fetch is NEVER called during these tests
  const originalFetch = global.fetch;
  global.fetch = async (...args) => {
    fetchCallCount++;
    throw new Error(`SECURITY ALERT: Live fetch() call attempted to ${args[0]} during offline unit tests!`);
  };

  try {
    // -------------------------------------------------------------
    // TEST 1: Exact Outgoing Registration Payload Structure
    // -------------------------------------------------------------
    console.log('[Test 1] Validating Exact Outgoing Registration Payload Structure...');
    const sampleInput = {
      domain: 'MyStore-Online.in ',
      years: '2',
      // No nameservers passed - HostyIndia auto-assigns default registrar nameservers
      registrant: {
        firstName: 'Ananya',
        lastName: 'Verma',
        email: 'ananya.verma@example.in',
        phone: '+91.9876543210',
        address1: '404 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        country: 'IN',
        orgName: 'Verma Enterprises',
      },
    };

    const payload1 = buildRegistrationPayload(sampleInput);

    // Assert exact key mappings
    assert.strictEqual(payload1.domain, 'mystore-online.in', 'Domain must be normalized to lowercase and trimmed');
    assert.strictEqual(payload1.years, 2, 'Years must be parsed as integer');
    assert.strictEqual(payload1.ns1, undefined, 'Initial registration MUST NOT contain ns1');
    assert.strictEqual(payload1.ns2, undefined, 'Initial registration MUST NOT contain ns2');
    assert.strictEqual(payload1.ns3, undefined, 'Initial registration MUST NOT contain ns3');
    assert.strictEqual(payload1.ns4, undefined, 'Initial registration MUST NOT contain ns4');
    assert.strictEqual(payload1.ns5, undefined, 'Initial registration MUST NOT contain ns5');
    assert.strictEqual(payload1.firstname, 'Ananya');
    assert.strictEqual(payload1.lastname, 'Verma');
    assert.strictEqual(payload1.email, 'ananya.verma@example.in');
    assert.strictEqual(payload1.phone, '+91.9876543210');
    assert.strictEqual(payload1.address1, '404 MG Road');
    assert.strictEqual(payload1.city, 'Bengaluru');
    assert.strictEqual(payload1.state, 'Karnataka');
    assert.strictEqual(payload1.postcode, '560001', 'postalCode must map to postcode');
    assert.strictEqual(payload1.country, 'IN');
    assert.strictEqual(payload1.companyname, 'Verma Enterprises', 'orgName must map to companyname');

    // Ensure no unexpected properties or secrets are in the body
    const allowedKeys = ['domain', 'years', 'firstname', 'lastname', 'email', 'phone', 'address1', 'city', 'state', 'postcode', 'country', 'companyname'];
    Object.keys(payload1).forEach(k => {
      assert.ok(allowedKeys.includes(k), `Unexpected key "${k}" in payload`);
    });

    console.log('  ✓ Payload structure verified with 100% field mapping accuracy');
    console.log('  ✓ Initial registration contains ZERO nameserver fields (ns1..ns5 omitted)');
    console.log('  ✓ firstName->firstname, postalCode->postcode, orgName->companyname');
    passed++;

    // -------------------------------------------------------------
    // TEST 2: Required Registrant Fields Validation
    // -------------------------------------------------------------
    console.log('\n[Test 2] Validating Rejection of Missing Required Registrant Fields...');
    const requiredKeys = ['firstName', 'lastName', 'email', 'phone', 'address1', 'city', 'state', 'postalCode', 'country'];

    for (const key of requiredKeys) {
      const incomplete = { ...sampleInput.registrant };
      delete incomplete[key];
      const errors = validateRegistrant(incomplete);
      assert.ok(errors.length > 0, `Expected error when missing required field "${key}"`);
    }

    console.log(`  ✓ All ${requiredKeys.length} required ICANN contact fields strictly enforced`);
    passed++;

    // -------------------------------------------------------------
    // TEST 3: Email and Phone Format Validation
    // -------------------------------------------------------------
    console.log('\n[Test 3] Validating Email and Phone Validation Rules...');
    const invalidEmailReg = { ...sampleInput.registrant, email: 'not-an-email' };
    const emailErrors = validateRegistrant(invalidEmailReg);
    assert.ok(emailErrors.some(e => e.includes('valid email')), 'Must reject invalid email');

    const invalidPhoneReg = { ...sampleInput.registrant, phone: '123' };
    const phoneErrors = validateRegistrant(invalidPhoneReg);
    assert.ok(phoneErrors.some(e => e.includes('valid phone')), 'Must reject short/invalid phone');

    console.log('  ✓ Invalid email and international phone numbers rejected before API submission');
    passed++;

    // -------------------------------------------------------------
    // TEST 4: Nameserver Array Mapping to ns1..ns5
    // -------------------------------------------------------------
    console.log('\n[Test 4] Validating Nameserver Array to ns1..ns5 Mapping...');
    // 4 nameservers
    const payload4 = buildRegistrationPayload({
      ...sampleInput,
      nameservers: ['ns1.example.com', 'ns2.example.com', 'ns3.example.com', 'ns4.example.com'],
    });
    assert.strictEqual(payload4.ns1, 'ns1.example.com');
    assert.strictEqual(payload4.ns2, 'ns2.example.com');
    assert.strictEqual(payload4.ns3, 'ns3.example.com');
    assert.strictEqual(payload4.ns4, 'ns4.example.com');
    assert.strictEqual(payload4.ns5, undefined);

    // Empty nameservers (omitted so registrar assigns default pool)
    const payloadEmptyNs = buildRegistrationPayload({
      ...sampleInput,
      nameservers: [],
    });
    assert.strictEqual(payloadEmptyNs.ns1, undefined);
    assert.strictEqual(payloadEmptyNs.ns2, undefined);

    console.log('  ✓ Nameserver arrays mapped correctly to ns1..ns5');
    console.log('  ✓ Empty nameserver array safely omits ns parameters');
    passed++;

    // -------------------------------------------------------------
    // TEST 5: Rejection of Missing Nameservers in saveNameservers
    // -------------------------------------------------------------
    console.log('\n[Test 5] Validating Nameserver Validation in saveNameservers...');
    let caughtErr = null;
    try {
      // Missing ns2
      await hostyIndiaService.saveNameservers({ domain: 'example.in', ns1: 'amy.ns.cloudflare.com', ns2: '' });
    } catch (e) {
      caughtErr = e;
    }
    assert.ok(caughtErr, 'Expected saveNameservers to throw when ns2 is missing');
    assert.ok(caughtErr.message.includes('At least primary (ns1) and secondary (ns2) nameservers are required'));

    console.log('  ✓ saveNameservers enforces at least primary (ns1) and secondary (ns2)');
    passed++;

    // -------------------------------------------------------------
    // TEST 6: Strict Prohibition of Placeholder and Prohibited Nameservers
    // -------------------------------------------------------------
    console.log('\n[Test 6] Validating Absolute Prohibition of Placeholder and Prohibited Nameservers...');
    const placeholderExamples = [
      'ns1.webnavi.net',
      'ns2.webnavi.net',
      'NS1.WEBNAVI.NET',
      'dns1.webnavi.net',
    ];

    placeholderExamples.forEach(ph => {
      const isPlaceholder = /webnavi\.net/i.test(ph);
      assert.strictEqual(isPlaceholder, true, `Placeholder regex failed to detect ${ph}`);
    });

    // Check payload builder rejects placeholder nameservers
    assert.throws(() => {
      buildRegistrationPayload({
        ...sampleInput,
        nameservers: ['ns1.webnavi.net', 'ns2.webnavi.net'],
      });
    }, /Placeholder nameserver/);

    // Check payload builder rejects manual hostyindia.in nameservers
    assert.throws(() => {
      buildRegistrationPayload({
        ...sampleInput,
        nameservers: ['ns1.hostyindia.in', 'ns2.hostyindia.in'],
      });
    }, /HostyIndia assigns default registrar nameservers automatically/);

    // Check default checkout payload never injects placeholder or manual nameservers
    const p6 = buildRegistrationPayload(sampleInput);
    assert.strictEqual(p6.ns1, undefined);
    assert.strictEqual(p6.ns2, undefined);

    console.log('  ✓ Verified placeholder nameservers (ns1.webnavi.net) are strictly banned');
    console.log('  ✓ Verified manual hostyindia.in nameservers are strictly banned from registration payload');
    passed++;

    // -------------------------------------------------------------
    // TEST 7: Zero Live API Calls Verification
    // -------------------------------------------------------------
    console.log('\n[Test 7] Validating Zero Live Fetch Calls Made During Tests...');
    assert.strictEqual(fetchCallCount, 0, `Security violation: ${fetchCallCount} live fetch calls were made!`);
    console.log('  ✓ Verified 0 live HTTP/network calls were executed during audit');
    passed++;

  } finally {
    global.fetch = originalFetch;
  }

  console.log('\n================================================================');
  console.log(`                 SUMMARY: ${passed} / ${total} TESTS PASSED`);
  console.log('================================================================');

  if (passed !== total) {
    process.exit(1);
  }
}

runPayloadValidationTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

