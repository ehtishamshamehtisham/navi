const crypto = require('crypto');
const { col } = require('./mongo');

/**
 * Deterministic SHA-256 hash of a capability token.
 * Only the hash is persisted in MongoDB.
 */
function hashToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

/**
 * Constant-time comparison of token hashes to mitigate timing attacks.
 */
function safeCompareHashes(hashA, hashB) {
  if (!hashA || !hashB || typeof hashA !== 'string' || typeof hashB !== 'string') return false;
  const bufA = Buffer.from(hashA, 'hex');
  const bufB = Buffer.from(hashB, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generate a cryptographically secure 256-bit capability token.
 */
function generateCapabilityToken() {
  return crypto.randomBytes(32).toString('hex');
}

class CustomerTokenService {
  /**
   * Generates a new 256-bit cryptographically secure capability token for a customer.
   * Stores ONLY the SHA-256 hash in MongoDB.
   * Returns the raw token string once to the caller.
   */
  async createCustomerToken(customerId, options = {}) {
    if (!customerId || typeof customerId !== 'string') {
      throw new Error('Valid customerId is required to generate customer token.');
    }

    const {
      expiresInDays = 30,
      description = 'Customer Portal Access Token',
      rawToken = null,
    } = options;

    const token = rawToken || generateCapabilityToken();
    const tokenHash = hashToken(token);
    const now = new Date();
    const expiresAt = expiresInDays
      ? new Date(now.getTime() + expiresInDays * 24 * 3600 * 1000).toISOString()
      : null;

    const tokens = await col('customer_tokens');
    await tokens.updateOne(
      { token_hash: tokenHash },
      {
        $set: {
          customer_id: customerId.trim(),
          token_hash: tokenHash,
          created_at: now.toISOString(),
          expires_at: expiresAt,
          revoked_at: null,
          description,
        },
      },
      { upsert: true }
    );

    return token;
  }

  /**
   * Validates an incoming customer capability token against a specific customerId.
   */
  async validateCustomerToken(customerId, rawToken) {
    if (!rawToken || typeof rawToken !== 'string') {
      return { valid: false, reason: 'MISSING_TOKEN', status: 401 };
    }

    const cleanToken = rawToken.trim();

    if (customerId && cleanToken.toLowerCase() === customerId.trim().toLowerCase()) {
      return {
        valid: false,
        reason: 'CUSTOMER_ID_NOT_A_SECRET',
        status: 401,
        message: 'A customer ID is a public identifier and cannot be used as an authentication credential.',
      };
    }

    if (cleanToken.length < 32) {
      return { valid: false, reason: 'INVALID_TOKEN_FORMAT', status: 401 };
    }

    const tokenHash = hashToken(cleanToken);
    const tokens = await col('customer_tokens');

    const match = await tokens.findOne({
      customer_id: customerId.trim(),
      token_hash: tokenHash,
    });

    if (match) {
      if (match.revoked_at) {
        return {
          valid: false,
          reason: 'TOKEN_REVOKED',
          status: 401,
          message: 'Customer capability token has been revoked.',
        };
      }

      if (match.expires_at && new Date(match.expires_at) < new Date()) {
        return {
          valid: false,
          reason: 'TOKEN_EXPIRED',
          status: 401,
          message: 'Customer capability token has expired.',
        };
      }

      return {
        valid: true,
        customerId: match.customer_id,
        createdAt: match.created_at,
      };
    }

    const otherCustomer = await tokens.findOne(
      { token_hash: tokenHash },
      { projection: { customer_id: 1 } }
    );

    if (otherCustomer && otherCustomer.customer_id !== customerId.trim()) {
      return {
        valid: false,
        reason: 'CROSS_CUSTOMER_FORBIDDEN',
        status: 403,
        message: 'Forbidden: Access denied. Token does not belong to the requested customer record.',
      };
    }

    return {
      valid: false,
      reason: 'INVALID_TOKEN',
      status: 401,
      message: 'Invalid customer capability token.',
    };
  }

  /**
   * Revoke a specific customer token.
   */
  async revokeToken(rawToken) {
    if (!rawToken) return false;
    const tokenHash = hashToken(rawToken);
    const tokens = await col('customer_tokens');
    const res = await tokens.updateOne(
      { token_hash: tokenHash },
      { $set: { revoked_at: new Date().toISOString() } }
    );
    return res.modifiedCount > 0;
  }

  /**
   * Revoke all tokens belonging to a customer.
   */
  async revokeAllCustomerTokens(customerId) {
    if (!customerId) return 0;
    const tokens = await col('customer_tokens');
    const res = await tokens.updateMany(
      { customer_id: customerId.trim(), revoked_at: null },
      { $set: { revoked_at: new Date().toISOString() } }
    );
    return res.modifiedCount;
  }
}

const customerTokenService = new CustomerTokenService();

module.exports = customerTokenService;
module.exports.CustomerTokenService = CustomerTokenService;
module.exports.hashToken = hashToken;
module.exports.safeCompareHashes = safeCompareHashes;
module.exports.generateCapabilityToken = generateCapabilityToken;
