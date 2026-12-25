const { getDb } = require('../services/db');

function runCleanup() {
  const db = getDb();
  console.log('--- Starting WebNavi Synthetic Data Cleanup ---');

  // Verify real order exists before touching anything
  const realOrderBefore = db.prepare("SELECT * FROM orders WHERE domain = 'digitalproducthb.shop'").get();
  if (!realOrderBefore) {
    throw new Error('ABORT: digitalproducthb.shop order NOT FOUND in orders table! Will not proceed.');
  }
  console.log(`Found genuine order: ${realOrderBefore.order_id} (${realOrderBefore.domain}), Status: ${realOrderBefore.status}, DNS: ${realOrderBefore.dns_status}`);

  const realZoneBefore = db.prepare("SELECT * FROM dns_zones WHERE domain = 'digitalproducthb.shop'").get();
  if (!realZoneBefore) {
    throw new Error('ABORT: digitalproducthb.shop zone NOT FOUND in dns_zones table! Will not proceed.');
  }
  console.log(`Found genuine zone: ${realZoneBefore.zone_id} (${realZoneBefore.domain}), Status: ${realZoneBefore.status}, Approval: ${realZoneBefore.approval_status}`);

  // Begin atomic transaction
  const cleanupTx = db.transaction(() => {
    // 1. Clean orders: delete all except ORD-WN-94770
    const deletedOrders = db.prepare("DELETE FROM orders WHERE order_id != 'ORD-WN-94770'").run();
    console.log(`Deleted ${deletedOrders.changes} synthetic test orders. Preserved ORD-WN-94770.`);

    // 2. Clean dns_zones: delete all except digitalproducthb.shop
    const deletedZones = db.prepare("DELETE FROM dns_zones WHERE domain != 'digitalproducthb.shop'").run();
    console.log(`Deleted ${deletedZones.changes} synthetic test zones. Preserved digitalproducthb.shop.`);

    // 3. Clean customer_tokens: delete all except cust-0b7151fb
    const deletedTokens = db.prepare("DELETE FROM customer_tokens WHERE customer_id != 'cust-0b7151fb'").run();
    console.log(`Deleted ${deletedTokens.changes} synthetic test tokens. Preserved cust-0b7151fb.`);

    // 4. Clean applications, project_stages, project_billings, project_messages, project_notifications, project_audit_logs
    const deletedApps = db.prepare("DELETE FROM applications").run();
    console.log(`Deleted ${deletedApps.changes} synthetic/demo applications.`);

    const deletedStages = db.prepare("DELETE FROM project_stages").run();
    console.log(`Deleted ${deletedStages.changes} project stages.`);

    const deletedBillings = db.prepare("DELETE FROM project_billings").run();
    console.log(`Deleted ${deletedBillings.changes} project billings.`);

    const deletedMessages = db.prepare("DELETE FROM project_messages").run();
    console.log(`Deleted ${deletedMessages.changes} project messages.`);

    const deletedNotifications = db.prepare("DELETE FROM project_notifications").run();
    console.log(`Deleted ${deletedNotifications.changes} project notifications.`);

    const deletedAudit = db.prepare("DELETE FROM project_audit_logs").run();
    console.log(`Deleted ${deletedAudit.changes} project audit logs.`);
  });

  cleanupTx();

  // Verify state after cleanup
  const remainingOrders = db.prepare("SELECT order_id, domain, status, dns_status, registrar_ref FROM orders").all();
  console.log('\nRemaining Orders in database:');
  console.table(remainingOrders);

  const remainingZones = db.prepare("SELECT domain, zone_id, status, approval_status, name_servers_json FROM dns_zones").all();
  console.log('\nRemaining DNS Zones in database:');
  console.table(remainingZones);

  const appCount = db.prepare("SELECT COUNT(*) as count FROM applications").get();
  console.log(`\nRemaining Applications in database: ${appCount.count}`);

  const msgCount = db.prepare("SELECT COUNT(*) as count FROM project_messages").get();
  console.log(`Remaining Messages in database: ${msgCount.count}`);

  console.log('\n--- Cleanup successfully completed! ---');
}

runCleanup();

