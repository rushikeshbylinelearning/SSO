const rateLimit = require('express-rate-limit');

/**
 * Rate Limiting Middleware
 * 
 * Implements IP-based and per-user rate limiting for brute-force protection.
 * Uses Redis if available, falls back to in-memory store.
 */

let RedisStore = null;
let Redis = null;
let redisClient = null;

// Try to load Redis support (optional)
if (process.env.REDIS_URL) {
  try {
    RedisStore = require('rate-limit-redis');
    Redis = require('ioredis');
    
    // Initialize Redis connection if available
    redisClient = new Redis(process.env.REDIS_URL, {
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      maxRetriesPerRequest: 3
    });
    
    redisClient.on('error', (err) => {
      console.warn('⚠️ Redis connection error, falling back to in-memory rate limiting:', err.message);
      redisClient = null;
    });
    
    redisClient.on('connect', () => {
      console.log('✅ Redis connected for rate limiting');
    });
  } catch (error) {
    console.warn('⚠️ Redis packages not installed or connection failed, using in-memory rate limiting:', error.message);
    console.warn('⚠️ For production, install: npm install ioredis rate-limit-redis');
    redisClient = null;
  }
}

/**
 * General API rate limiter
 * 100 requests per 15 minutes per IP
 */
const apiLimiter = rateLimit({
  store: redisClient ? new RedisStore({
    client: redisClient,
    prefix: 'rl:api:'
  }) : undefined,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: {
    error: 'Too many requests from this IP, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  skip: (req) => {
    // Skip rate limiting for health checks and well-known endpoints
    return req.path === '/health' || 
           req.path.startsWith('/.well-known/') ||
           req.path === '/metrics';
  }
});

/**
 * Strict authentication rate limiter
 * 10 login attempts per 15 minutes per IP
 */
const authLimiter = rateLimit({
  store: redisClient ? new RedisStore({
    client: redisClient,
    prefix: 'rl:auth:'
  }) : undefined,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Limit each IP to 10 auth requests per windowMs
  message: {
    error: 'Too many authentication attempts from this IP, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false, // Count all attempts, including successful ones
  skipFailedRequests: false
});

/**
 * Per-user rate limiter (for additional protection)
 * Uses user ID from request if available
 */
const userLimiter = rateLimit({
  store: redisClient ? new RedisStore({
    client: redisClient,
    prefix: 'rl:user:'
  }) : undefined,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // Limit each user to 20 requests per windowMs
  keyGenerator: (req) => {
    // Use user ID if available, otherwise fall back to IP
    return req.user?.id || req.ip || 'unknown';
  },
  message: {
    error: 'Too many requests for this account, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Only apply to authenticated requests
    return !req.user;
  }
});

/**
 * Token validation rate limiter
 * 50 validations per 5 minutes per IP
 */
const tokenValidationLimiter = rateLimit({
  store: redisClient ? new RedisStore({
    client: redisClient,
    prefix: 'rl:token:'
  }) : undefined,
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 50, // Limit each IP to 50 token validations per windowMs
  message: {
    error: 'Too many token validation requests, please try again later.',
    retryAfter: '5 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false
});

module.exports = {
  apiLimiter,
  authLimiter,
  userLimiter,
  tokenValidationLimiter,
  redisClient
};

