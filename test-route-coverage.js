const app = require('./server');

// Extract all registered routes from Express app
function getRoutes() {
  const routes = [];

  function print(path, layer) {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      paths.forEach(p => {
        layer.route.stack.forEach((subLayer) => {
          const method = subLayer.method.toUpperCase();
          routes.push({ method, path: (path + p).replace(/\/+/g, '/') });
        });
      });
    } else if (layer.name === 'router' && layer.handle.stack) {
      let routerPath = '';
      if (layer.regexp) {
        // Express converts mounted paths like '/api/domains' into regex
        const match = layer.regexp.source
          .replace('^\\', '')
          .replace('\\/?(?=\\/|$)', '')
          .replace(/\\\//g, '/');
        if (match && match !== '/') routerPath = match;
      }
      layer.handle.stack.forEach((sub) => {
        print(path + routerPath, sub);
      });
    }
  }

  app._router.stack.forEach((layer) => {
    print('', layer);
  });

  return routes;
}

const expressRoutes = getRoutes();
console.log('================================================================');
console.log('            EXPRESS REGISTERED BACKEND ROUTES');
console.log('================================================================');
expressRoutes.forEach(r => console.log(`  ${r.method.padEnd(6)} ${r.path}`));

// List of frontend fetch calls identified
const frontendCalls = [
  { method: 'POST', path: '/api/domains/check' },
  { method: 'GET',  path: '/api/domains/balance' },
  { method: 'POST', path: '/api/orders/quote' },
  { method: 'POST', path: '/api/orders/checkout' },
  { method: 'GET',  path: '/api/orders/:orderId' },
  { method: 'GET',  path: '/api/orders/:orderId/invoice' },
  { method: 'GET',  path: '/api/orders/customer/:customerId' },
  { method: 'POST', path: '/api/orders/:orderId/recover' },
  { method: 'POST', path: '/api/orders/:orderId/setup-dns' },
  { method: 'GET',  path: '/api/dns/status' },
  { method: 'GET',  path: '/api/dns/zones' },
  { method: 'POST', path: '/api/dns/zones' },
  { method: 'GET',  path: '/api/dns/zones/live' },
  { method: 'GET',  path: '/api/dns/zones/:domain' },
  { method: 'POST', path: '/api/dns/zones/:domain/submit-nameservers' },
  { method: 'POST', path: '/api/dns/zones/:domain/verify' },
  { method: 'POST', path: '/api/dns/sync-all' },
  { method: 'GET',  path: '/api/admin/wallet' },
  { method: 'GET',  path: '/api/admin/orders' },
  { method: 'GET',  path: '/api/admin/orders/:orderId' },
  { method: 'POST', path: '/api/admin/orders/:orderId/sync' },
  { method: 'GET',  path: '/api/admin/orders/:orderId/nameservers' },
  { method: 'POST', path: '/api/applications' },
  { method: 'GET',  path: '/api/admin/applications' },
  { method: 'GET',  path: '/api/applications/:clientId' },
  { method: 'GET',  path: '/api/applications/:clientId/messages' },
  { method: 'POST', path: '/api/applications/:clientId/messages' },
];

console.log('\n================================================================');
console.log('       MATCHING FRONTEND FETCH CALLS TO BACKEND ROUTES');
console.log('================================================================');

let missing = 0;
for (const call of frontendCalls) {
  // Normalize param names like :orderId or :clientId to regex
  const regexPattern = new RegExp('^' + call.path.replace(/:[a-zA-Z0-9_]+/g, ':[^/]+') + '$');
  const match = expressRoutes.find(r => r.method === call.method && regexPattern.test(r.path));
  if (match) {
    console.log(`  ✓ ${call.method.padEnd(5)} ${call.path.padEnd(42)} -> ${match.path}`);
  } else {
    console.error(`  ✕ MISSING ROUTE: ${call.method} ${call.path}`);
    missing++;
  }
}

if (missing === 0) {
  console.log('\n✓ 100% of frontend API endpoints match active Express backend routes!');
} else {
  console.error(`\n✕ ${missing} frontend API endpoints are missing from backend!`);
}
