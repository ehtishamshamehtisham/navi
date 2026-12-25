const db = require('./services/db').getDb();

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
console.log('Tables in database:');
for (const t of tables) {
  const count = db.prepare(`SELECT COUNT(*) as c FROM "${t.name}"`).get().c;
  console.log(`  - ${t.name}: ${count} rows`);
}

console.log('\n--- Orders table sample ---');
const orders = db.prepare('SELECT order_id, domain, status, dns_status, registrar_ref, total_amount, created_at FROM orders ORDER BY created_at DESC').all();
console.log(`Total orders: ${orders.length}`);
orders.forEach(o => {
  console.log(`  [${o.order_id}] domain: ${o.domain} | status: ${o.status} | dns: ${o.dns_status} | ref: ${o.registrar_ref} | date: ${o.created_at}`);
});

console.log('\n--- DNS Zones sample ---');
const zones = db.prepare('SELECT id, domain, zone_id, status, approval_status, nameservers_submitted_to_registrar, created_at FROM dns_zones ORDER BY created_at DESC').all();
console.log(`Total DNS zones: ${zones.length}`);
zones.forEach(z => {
  console.log(`  [${z.id}] domain: ${z.domain} | zone_id: ${z.zone_id} | status: ${z.status} | approval: ${z.approval_status} | date: ${z.created_at}`);
});

console.log('\n--- Applications sample ---');
const apps = db.prepare('SELECT client_id, ticket_id, full_name, business_name, preferred_domain, current_stage, created_at FROM applications ORDER BY created_at DESC').all();
console.log(`Total applications: ${apps.length}`);
apps.forEach(a => {
  console.log(`  [${a.client_id}] ticket: ${a.ticket_id} | name: ${a.full_name} | biz: ${a.business_name} | stage: ${a.current_stage} | date: ${a.created_at}`);
});

