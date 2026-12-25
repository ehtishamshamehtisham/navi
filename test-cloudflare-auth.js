require('dotenv').config();

async function testCloudflareConnection() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;

  if (!token) {
    console.error('FAIL: CLOUDFLARE_API_TOKEN is missing in .env');
    process.exit(1);
  }

  if (!accountId) {
    console.error('FAIL: CLOUDFLARE_ACCOUNT_ID is missing in .env');
    process.exit(1);
  }

  // Mask token for safe diagnostic display (never show secret payload)
  const maskedToken = token.length > 8 
    ? `${token.substring(0, 5)}...${token.substring(token.length - 4)}` 
    : '***';

  console.log('========================================================');
  console.log('       CLOUDFLARE API CONNECTION & AUTHENTICATION TEST');
  console.log('========================================================');
  console.log(`Configured Account ID : ${accountId}`);
  console.log(`Configured API Token  : ${maskedToken} (length: ${token.length})`);
  console.log('--------------------------------------------------------');

  console.log('\n[1/2] Verifying API Token: GET https://api.cloudflare.com/client/v4/user/tokens/verify');
  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/user/tokens/verify', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token.trim()}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await res.json();
    console.log(`Status Code : HTTP ${res.status} ${res.statusText}`);
    console.log(`Success     : ${data.success}`);

    if (data.success && data.result) {
      console.log(`Token ID    : ${data.result.id}`);
      console.log(`Token Status: ${data.result.status} (active)`);
      if (data.result.expires_on) console.log(`Expires On  : ${data.result.expires_on}`);
      if (data.result.not_before) console.log(`Not Before  : ${data.result.not_before}`);
      console.log('>> Authentication: SUCCESSFUL');
    } else {
      console.log('>> Authentication: FAILED');
      if (data.errors && data.errors.length) {
        data.errors.forEach(err => console.log(`Error [code ${err.code}]: ${err.message}`));
      }
    }

    if (data.messages && data.messages.length) {
      data.messages.forEach(msg => console.log(`Message: ${msg.message || JSON.stringify(msg)}`));
    }
  } catch (err) {
    console.error('Token verification HTTP request error:', err.message);
  }

  console.log('\n[2/2] Retrieving Account Details for Account ID:', accountId);
  try {
    const accRes = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId.trim())}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token.trim()}`,
        'Content-Type': 'application/json',
      },
    });

    const accData = await accRes.json();
    console.log(`Status Code : HTTP ${accRes.status} ${accRes.statusText}`);

    if (accData.success && accData.result) {
      console.log(`Account ID  : ${accData.result.id}`);
      console.log(`Account Name: ${accData.result.name}`);
      console.log(`Account Type: ${accData.result.type || 'standard'}`);
      if (accData.result.settings) {
        console.log(`2FA Enforced: ${accData.result.settings.enforce_twofactor}`);
      }
      console.log('>> Account Connection Status: CONNECTED & VERIFIED');
    } else {
      console.log(`Direct lookup returned HTTP ${accRes.status}. Querying accessible accounts list...`);
      const listRes = await fetch('https://api.cloudflare.com/client/v4/accounts', {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token.trim()}`,
          'Content-Type': 'application/json',
        },
      });
      const listData = await listRes.json();
      if (listData.success && listData.result) {
        const matched = listData.result.find(a => a.id === accountId.trim());
        if (matched) {
          console.log(`Account ID  : ${matched.id}`);
          console.log(`Account Name: ${matched.name}`);
          console.log(`Account Type: ${matched.type || 'standard'}`);
          console.log('>> Account Connection Status: CONNECTED & VERIFIED');
        } else {
          console.log(`>> Account Connection: NOT MATCHED. Accessible accounts:`);
          listData.result.forEach(a => console.log(`   - ${a.id} (${a.name})`));
        }
      } else {
        console.log('>> Account Connection Status: FAILED');
        if (listData.errors) {
          listData.errors.forEach(err => console.log(`Error [code ${err.code}]: ${err.message}`));
        }
      }
    }
  } catch (err) {
    console.error('Account lookup HTTP request error:', err.message);
  }

  console.log('\n========================================================');
  console.log('                      TEST SUMMARY');
  console.log('========================================================');
}

testCloudflareConnection();

