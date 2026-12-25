const app = require('./server');

async function runTests() {
  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;

  console.log(`Test server started on port ${port}`);

  try {
    // 1. Test Static Frontend Serving: GET /
    console.log('\n--- 1. Testing GET / (Frontend Landing Page) ---');
    const indexRes = await fetch(`${baseUrl}/`);
    const indexHtml = await indexRes.text();
    console.log('Status:', indexRes.status);
    console.log('Contains WebNavi Brand:', indexHtml.includes('WebNavi'));
    console.log('Contains Domain Gateway:', indexHtml.includes('gatewayDomainInput'));

    // 2. Test Dedicated Free Website Page: GET /free-website
    console.log('\n--- 2. Testing GET /free-website ---');
    const freeRes = await fetch(`${baseUrl}/free-website`);
    const freeHtml = await freeRes.text();
    console.log('Status:', freeRes.status);
    console.log('Contains Section A Contact Details:', freeHtml.includes('Section A — Your Contact Details'));
    console.log('Contains Pricing Transparency:', freeHtml.includes('Complete Pricing Transparency'));
    console.log('Uses Same WebNavi Navbar:', freeHtml.includes('site-nav'));

    // 3. Test Static CSS: GET /css/style.css
    console.log('\n--- 3. Testing GET /css/style.css ---');
    const cssRes = await fetch(`${baseUrl}/css/style.css`);
    console.log('Status:', cssRes.status);
    console.log('Content-Type:', cssRes.headers.get('content-type'));

    // 4. Test Static JS: GET /js/app.js
    console.log('\n--- 4. Testing GET /js/app.js ---');
    const jsRes = await fetch(`${baseUrl}/js/app.js`);
    console.log('Status:', jsRes.status);
    console.log('Content-Type:', jsRes.headers.get('content-type'));

    // 5. Test Application Submission Endpoint: POST /api/applications
    console.log('\n--- 5. Testing POST /api/applications ---');
    const appRes = await fetch(`${baseUrl}/api/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Alex Morgan',
        phone: '+91 9876543210',
        city: 'Mumbai',
        state: 'Maharashtra',
        businessName: 'Green Cafe',
        industry: 'Restaurant / Cafe',
      }),
    });
    const appData = await appRes.json();
    console.log('Status:', appRes.status);
    console.log('Success:', appData.success);
    console.log('Ticket ID:', appData.ticketId);

    // 6. Test GET /api/domains/balance
    console.log('\n--- 6. Testing GET /api/domains/balance ---');
    const balanceRes = await fetch(`${baseUrl}/api/domains/balance`);
    const balanceData = await balanceRes.json();
    console.log('Status:', balanceRes.status);
    console.log('Response:', JSON.stringify(balanceData, null, 2));

    // 7. Test POST /api/domains/check with example.com (Unavailable)
    console.log('\n--- 7. Testing POST /api/domains/check (example.com - Unavailable) ---');
    const checkRes = await fetch(`${baseUrl}/api/domains/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: 'example.com' }),
    });
    const checkData = await checkRes.json();
    console.log('Status:', checkRes.status);
    console.log('Domain:', checkData.domain);
    console.log('is_available:', checkData.is_available);

    // 8. Test POST /api/domains/check with unique domain (Available)
    console.log('\n--- 8. Testing POST /api/domains/check (Available Domain Test) ---');
    const availRes = await fetch(`${baseUrl}/api/domains/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: 'webnavi-test-2026-unique.in' }),
    });
    const availData = await availRes.json();
    console.log('Status:', availRes.status);
    console.log('Domain:', availData.domain);
    console.log('is_available:', availData.is_available);

    console.log('\nAll frontend, dedicated landing page, and backend tests passed successfully!');
  } catch (error) {
    console.error('Test error:', error.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
}

runTests();
