/**
 * MongoDB-Backed Persistent Rate Limiter Middleware
 *
 * Provides shared, persistent rate-limiting across serverless invocations.
 */

const { col } = require('../services/mongo');

function dbRateLimit({
  windowMs = 15 * 60 * 1000,
  max = 10,
  prefix = 'rl',
  message = 'Too many requests. Please try again later.',
  keyGenerator = null,
}) {
  return async function rateLimitMiddleware(req, res, next) {
    let clientKey;
    if (typeof keyGenerator === 'function') {
      clientKey = keyGenerator(req);
    } else {
      const forwarded = req.headers['x-forwarded-for'];
      const rawIp = forwarded ? forwarded.split(',')[0].trim() : (req.ip || (req.socket ? req.socket.remoteAddress : '127.0.0.1'));
      clientKey = rawIp || '127.0.0.1';
    }

    const fullKey = `${prefix}:${clientKey}`;
    const now = Date.now();

    try {
      const rlCol = await col('rate_limits');
      await rlCol.deleteMany({ reset_at: { $lte: now } });

      const row = await rlCol.findOne({ key: fullKey });

      if (!row || row.reset_at <= now) {
        const resetAt = now + windowMs;
        await rlCol.updateOne(
          { key: fullKey },
          { $set: { key: fullKey, hits: 1, reset_at: resetAt } },
          { upsert: true }
        );

        res.setHeader('X-RateLimit-Limit', max);
        res.setHeader('X-RateLimit-Remaining', Math.max(0, max - 1));
        res.setHeader('X-RateLimit-Reset', Math.ceil(resetAt / 1000));
        return next();
      }

      if (row.hits >= max) {
        const retryAfterSec = Math.max(1, Math.ceil((row.reset_at - now) / 1000));
        res.setHeader('Retry-After', retryAfterSec);
        res.setHeader('X-RateLimit-Limit', max);
        res.setHeader('X-RateLimit-Remaining', 0);
        res.setHeader('X-RateLimit-Reset', Math.ceil(row.reset_at / 1000));

        return res.status(429).json({
          success: false,
          error: message,
          code: 'RATE_LIMIT_EXCEEDED',
          retryAfter: retryAfterSec,
        });
      }

      const updatedHits = row.hits + 1;
      await rlCol.updateOne({ key: fullKey }, { $inc: { hits: 1 } });

      res.setHeader('X-RateLimit-Limit', max);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, max - updatedHits));
      res.setHeader('X-RateLimit-Reset', Math.ceil(row.reset_at / 1000));
      return next();
    } catch (err) {
      console.warn('[RateLimiter DB Warning]', err.message);
      return next();
    }
  };
}

module.exports = {
  dbRateLimit,
};
