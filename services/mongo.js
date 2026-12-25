const { MongoClient } = require('mongodb');

const globalCache = globalThis.__webnaviMongoCache || (globalThis.__webnaviMongoCache = {
  clientPromise: null,
  indexesPromise: null,
});

function getMongoUri() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not set. Add your MongoDB Atlas connection string to .env / Vercel.');
  }
  return uri;
}

function getDbName() {
  return (process.env.MONGODB_DB || 'webnavi').trim() || 'webnavi';
}

async function getClient() {
  if (!globalCache.clientPromise) {
    const uri = getMongoUri();
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
    });
    globalCache.clientPromise = client.connect().catch((err) => {
      globalCache.clientPromise = null;
      throw err;
    });
  }
  return globalCache.clientPromise;
}

async function ensureIndexes(db) {
  await Promise.all([
    db.collection('orders').createIndex({ order_id: 1 }, { unique: true }),
    db.collection('orders').createIndex({ domain: 1 }),
    db.collection('orders').createIndex({ customer_id: 1 }),
    db.collection('orders').createIndex({ order_token_hash: 1 }),

    db.collection('customer_tokens').createIndex({ token_hash: 1 }, { unique: true }),
    db.collection('customer_tokens').createIndex({ customer_id: 1 }),

    db.collection('dns_zones').createIndex({ zone_id: 1 }, { unique: true }),
    db.collection('dns_zones').createIndex({ domain: 1 }, { unique: true }),
    db.collection('dns_zones').createIndex({ order_id: 1 }),

    db.collection('applications').createIndex({ ticket_id: 1 }, { unique: true }),
    db.collection('applications').createIndex({ customer_id: 1 }),
    db.collection('applications').createIndex({ email: 1 }),

    db.collection('project_stages').createIndex({ id: 1 }, { unique: true }),
    db.collection('project_stages').createIndex({ client_id: 1 }),
    db.collection('project_messages').createIndex({ id: 1 }, { unique: true }),
    db.collection('project_messages').createIndex({ client_id: 1 }),
    db.collection('project_previews').createIndex({ id: 1 }, { unique: true }),
    db.collection('project_previews').createIndex({ client_id: 1 }),
    db.collection('project_revisions').createIndex({ id: 1 }, { unique: true }),
    db.collection('project_revisions').createIndex({ client_id: 1 }),
    db.collection('project_notifications').createIndex({ id: 1 }, { unique: true }),
    db.collection('project_notifications').createIndex({ client_id: 1 }),
    db.collection('project_billings').createIndex({ client_id: 1 }, { unique: true }),
    db.collection('project_payments').createIndex({ id: 1 }, { unique: true }),
    db.collection('project_payments').createIndex({ client_id: 1 }),
    db.collection('project_audit_logs').createIndex({ id: 1 }, { unique: true }),
    db.collection('project_audit_logs').createIndex({ client_id: 1 }),

    db.collection('domain_tld_pricing').createIndex({ tld: 1 }, { unique: true }),
    db.collection('competitor_tld_pricing').createIndex({ tld: 1, competitor_name: 1 }, { unique: true }),

    db.collection('visitors').createIndex({ visitor_id: 1 }, { unique: true }),
    db.collection('visitor_sessions').createIndex({ session_id: 1 }, { unique: true }),
    db.collection('visitor_sessions').createIndex({ visitor_id: 1 }),
    db.collection('visitor_pageviews').createIndex({ visitor_id: 1 }),
    db.collection('visitor_pageviews').createIndex({ session_id: 1 }),
    db.collection('visitor_pageviews').createIndex({ viewed_at: 1 }),
    db.collection('cookie_consents').createIndex({ visitor_id: 1 }, { unique: true }),

    db.collection('customers').createIndex({ id: 1 }, { unique: true }),
    db.collection('customers').createIndex({ email: 1 }, { unique: true }),
    db.collection('customer_sessions').createIndex({ session_token_hash: 1 }, { unique: true }),
    db.collection('customer_sessions').createIndex({ customer_id: 1 }),
    db.collection('password_resets').createIndex({ token_hash: 1 }, { unique: true }),
    db.collection('password_resets').createIndex({ customer_id: 1 }),
    db.collection('email_verification_tokens').createIndex({ token_hash: 1 }, { unique: true }),
    db.collection('email_verification_tokens').createIndex({ customer_id: 1 }),

    db.collection('rate_limits').createIndex({ key: 1 }, { unique: true }),
    db.collection('rate_limits').createIndex({ reset_at: 1 }),
  ]);
}

async function getMongoDb() {
  const client = await getClient();
  const db = client.db(getDbName());
  if (!globalCache.indexesPromise) {
    globalCache.indexesPromise = ensureIndexes(db).catch((err) => {
      globalCache.indexesPromise = null;
      throw err;
    });
  }
  await globalCache.indexesPromise;
  return db;
}

async function col(name) {
  const db = await getMongoDb();
  return db.collection(name);
}

async function closeMongo() {
  if (globalCache.clientPromise) {
    const client = await globalCache.clientPromise;
    await client.close();
    globalCache.clientPromise = null;
    globalCache.indexesPromise = null;
  }
}

module.exports = {
  getMongoDb,
  col,
  closeMongo,
};

