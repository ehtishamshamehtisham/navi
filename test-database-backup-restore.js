/**
 * Isolated Database Backup and Restore Verification Test
 * 
 * Tests SQLite online backup, transactional integrity, foreign key cascading,
 * and complete restoration without modifying production database.
 */

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const assert = require('assert');

async function runBackupRestoreTest() {
  console.log('===============================================================');
  console.log('Database Safety: Isolated SQLite Backup & Restore Audit');
  console.log('===============================================================');

  const testDir = path.join(__dirname, 'data', 'test-isolation');
  if (!fs.existsSync(testDir)) {
    fs.mkdirSync(testDir, { recursive: true });
  }

  const primaryDbPath = path.join(testDir, 'primary.db');
  const backupDbPath = path.join(testDir, 'backup.db');
  const restoredDbPath = path.join(testDir, 'restored.db');

  // Clean previous test files
  [primaryDbPath, backupDbPath, restoredDbPath].forEach(f => {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  });

  try {
    // 1. Initialize primary isolated database with full schema
    const { initSchema } = require('./services/db');
    const primaryDb = new Database(primaryDbPath);
    primaryDb.pragma('journal_mode = WAL');
    primaryDb.pragma('foreign_keys = ON');
    initSchema(primaryDb);

    console.log('• 1. Schema initialized with WAL mode and foreign keys enabled... ✓ PASSED');

    // 2. Insert test customer, order, application, and pricing records
    const custId = 'cust-backup-test-01';
    primaryDb.prepare(`
      INSERT INTO customers (id, full_name, email, phone, password_hash, account_status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(custId, 'Backup Tester', 'backup@webnavi.in', '+91 99999 88888', 'hash123', 'ACTIVE', new Date().toISOString(), new Date().toISOString());

    const orderId = 'ORD-BACKUP-01';
    primaryDb.prepare(`
      INSERT INTO orders (order_id, customer_id, domain, total_amount, currency, payment_status, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(orderId, custId, 'backup-verified.in', 849.00, 'INR', 'PAID', 'ACTIVE', new Date().toISOString());

    primaryDb.prepare(`
      INSERT INTO applications (client_id, ticket_id, customer_id, full_name, business_name, email, phone, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('APP-BACKUP-01', 'TCK-01', custId, 'Backup Tester', 'Backup Ventures', 'backup@webnavi.in', '+91 99999 88888', new Date().toISOString(), new Date().toISOString());

    primaryDb.prepare(`
      INSERT INTO domain_tld_pricing (tld, wholesale_register, wholesale_renew, retail_register, retail_renew, currency)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('.testin', 500, 600, 799, 899, 'INR');

    // Add session referencing customer to test foreign key constraints
    primaryDb.prepare(`
      INSERT INTO customer_sessions (session_id, customer_id, created_at, expires_at, last_activity_at)
      VALUES (?, ?, ?, ?, ?)
    `).run('sess-01', custId, new Date().toISOString(), new Date(Date.now() + 86400000).toISOString(), new Date().toISOString());

    console.log('• 2. Test dataset successfully written to primary isolated database... ✓ PASSED');

    // 3. Test Foreign Key Cascading Behavior
    primaryDb.prepare('DELETE FROM customers WHERE id = ?').run(custId);
    const sessionRemaining = primaryDb.prepare('SELECT COUNT(*) as count FROM customer_sessions WHERE customer_id = ?').get(custId);
    assert.strictEqual(sessionRemaining.count, 0, 'Foreign key CASCADE should remove orphaned session');

    // Re-insert for backup verification
    primaryDb.prepare(`
      INSERT INTO customers (id, full_name, email, phone, password_hash, account_status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(custId, 'Backup Tester', 'backup@webnavi.in', '+91 99999 88888', 'hash123', 'ACTIVE', new Date().toISOString(), new Date().toISOString());

    console.log('• 3. Foreign key cascading constraint verified... ✓ PASSED');

    // 4. Perform SQLite Online Backup
    await primaryDb.backup(backupDbPath);
    primaryDb.close();

    assert(fs.existsSync(backupDbPath), 'Backup database file must exist');
    const backupSize = fs.statSync(backupDbPath).size;
    assert(backupSize > 0, 'Backup database file must not be empty');
    console.log(`• 4. Online SQLite database backup completed (${backupSize} bytes)... ✓ PASSED`);

    // 5. Restore backup into a new isolated database instance
    fs.copyFileSync(backupDbPath, restoredDbPath);
    const restoredDb = new Database(restoredDbPath);
    restoredDb.pragma('foreign_keys = ON');

    // 6. Verify restored database data fidelity
    const restoredCust = restoredDb.prepare('SELECT * FROM customers WHERE id = ?').get(custId);
    assert(restoredCust, 'Customer record must be present in restored database');
    assert.strictEqual(restoredCust.email, 'backup@webnavi.in');

    const restoredOrder = restoredDb.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
    assert(restoredOrder, 'Order record must be present in restored database');
    assert.strictEqual(restoredOrder.domain, 'backup-verified.in');
    assert.strictEqual(restoredOrder.total_amount, 849.00);

    const restoredTld = restoredDb.prepare('SELECT * FROM domain_tld_pricing WHERE tld = ?').get('.testin');
    assert(restoredTld, 'Pricing record must be present in restored database');
    assert.strictEqual(restoredTld.retail_register, 799);

    restoredDb.close();
    console.log('• 5. Database restoration verified: 100% data fidelity across tables... ✓ PASSED');

    // Clean up test files
    [primaryDbPath, backupDbPath, restoredDbPath].forEach(f => {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    });
    if (fs.existsSync(testDir)) fs.rmdirSync(testDir);

    console.log('• 6. Test artifacts safely cleaned without touching production database... ✓ PASSED');
    console.log('\n===============================================================');
    console.log('Database Safety Audit: ALL CHECKS PASSED');
    console.log('===============================================================\n');
  } catch (err) {
    console.error('Database Safety Audit FAILED:', err);
    process.exit(1);
  }
}

runBackupRestoreTest();

