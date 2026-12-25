require('dotenv').config();
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { getMongoDb, closeMongo } = require('../services/mongo');

const TABLES_TO_MIGRATE = [
  { name: 'customers', keyFields: ['id'] },
  { name: 'customer_sessions', keyFields: ['session_id'] },
  { name: 'customer_tokens', keyFields: ['token_hash'] },
  { name: 'email_verification_tokens', keyFields: ['token_hash'] },
  { name: 'password_resets', keyFields: ['token_hash'] },
  { name: 'orders', keyFields: ['order_id'] },
  { name: 'dns_zones', keyFields: ['domain'] },
  { name: 'applications', keyFields: ['client_id'] },
  { name: 'project_stages', keyFields: ['id'] },
  { name: 'project_messages', keyFields: ['id'] },
  { name: 'project_previews', keyFields: ['id'] },
  { name: 'project_revisions', keyFields: ['id'] },
  { name: 'project_notifications', keyFields: ['id'] },
  { name: 'project_billings', keyFields: ['client_id'] },
  { name: 'project_payments', keyFields: ['id'] },
  { name: 'project_audit_logs', keyFields: ['id'] },
  { name: 'domain_tld_pricing', keyFields: ['tld'] },
  { name: 'competitor_tld_pricing', keyFields: ['tld', 'competitor_name'] },
  { name: 'visitors', keyFields: ['visitor_id'] },
  { name: 'visitor_sessions', keyFields: ['session_id'] },
  { name: 'cookie_consents', keyFields: ['visitor_id'] },
];

function transformRow(table, row) {
  const doc = { ...row };
  if (table === 'orders') {
    doc.registrant = row.registrant_json ? JSON.parse(row.registrant_json) : {};
    doc.nameservers = row.nameservers_json ? JSON.parse(row.nameservers_json) : [];
    doc.logs = row.logs_json ? JSON.parse(row.logs_json) : [];
    delete doc.registrant_json;
    delete doc.nameservers_json;
    delete doc.logs_json;
  } else if (table === 'dns_zones') {
    doc.nameservers = row.nameservers_json ? JSON.parse(row.nameservers_json) : [];
    doc.registrar_nameservers = row.registrar_nameservers_json ? JSON.parse(row.registrar_nameservers_json) : [];
    doc.latest_registrar_response = row.latest_registrar_response_json ? JSON.parse(row.latest_registrar_response_json) : null;
    doc.cached_records = row.cached_records_json ? JSON.parse(row.cached_records_json) : [];
    doc.notifications = row.notifications_json ? JSON.parse(row.notifications_json) : [];
    doc.logs = row.logs_json ? JSON.parse(row.logs_json) : [];
    doc.nameservers_submitted_to_registrar = Boolean(row.nameservers_submitted_to_registrar);
    delete doc.nameservers_json;
    delete doc.registrar_nameservers_json;
    delete doc.latest_registrar_response_json;
    delete doc.cached_records_json;
    delete doc.notifications_json;
    delete doc.logs_json;
  } else if (table === 'customer_sessions') {
    doc.session_token_hash = doc.session_token_hash || doc.session_id;
  }
  return doc;
}

async function main() {
  const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'webnavi.db');
  if (!fs.existsSync(dbPath)) {
    throw new Error(`SQLite database not found at ${dbPath}`);
  }

  const sqlite = new Database(dbPath, { readonly: true });
  const mongoDb = await getMongoDb();

  console.log(`[Migrate] Connected to MongoDB (${mongoDb.databaseName}). Migrating from ${dbPath}...`);

  for (const { name, keyFields } of TABLES_TO_MIGRATE) {
    const exists = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name);
    if (!exists) continue;

    const rows = sqlite.prepare(`SELECT * FROM ${name}`).all();
    if (rows.length === 0) {
      console.log(`- ${name}: 0 rows (skipped)`);
      continue;
    }

    const col = mongoDb.collection(name);
    const ops = [];
    for (const row of rows) {
      const doc = transformRow(name, row);
      const filter = {};
      let missingKey = false;
      for (const k of keyFields) {
        if (doc[k] === undefined || doc[k] === null) missingKey = true;
        filter[k] = doc[k];
      }
      if (missingKey) continue;
      ops.push({
        updateOne: {
          filter,
          update: { $set: doc },
          upsert: true,
        },
      });
    }

    if (ops.length > 0) {
      await col.bulkWrite(ops, { ordered: false });
    }
    console.log(`- ${name}: migrated ${ops.length} rows`);
  }

  sqlite.close();
  await closeMongo();
  console.log('[Migrate] Completed successfully.');
}

main().catch((err) => {
  console.error('[Migrate Error]', err.message);
  process.exit(1);
});

