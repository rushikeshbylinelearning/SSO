const helmet = require('helmet');
// CORRECTED: The express-rate-limit import is no longer needed.
// const rateLimit = require('express-rate-limit');

/**
 * Security middleware configuration
 */
const securityMiddleware = (app) => {
  // Helmet for security headers - allow iframe embedding
  // Note: frame-ancestors will be set dynamically in securityHeaders middleware
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"],
        frameSrc: ["'self'", "http://localhost:*", "https://*"], // Allow iframes for embedding apps
        // frame-ancestors is set dynamically in securityHeaders middleware based on registered apps
        objectSrc: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true
    },
    frameguard: false, // Disable helmet's X-Frame-Options (we'll handle it manually)
  }));

  // --- START OF CORRECTED CODE BLOCK ---
  // CORRECTED: The entire rate-limiting feature has been removed as requested.
  // This will prevent the "429 Too Many Requests" error during login attempts.
  /*
  // Rate limiting for API endpoints
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    message: {
      error: 'Too many requests from this IP, please try again later.',
      retryAfter: '15 minutes'
    },
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Stricter rate limiting for auth endpoints
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10, // limit each IP to 10 auth requests per windowMs
    message: {
      error: 'Too many authentication attempts, please try again later.',
      retryAfter: '15 minutes'
    },
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Apply rate limiting
  app.use('/api/', apiLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/auto-login', authLimiter);
  */
  // --- END OF CORRECTED CODE BLOCK ---
};

/**
 * HTTPS enforcement middleware
 */
const httpsEnforcement = (app) => {
  app.use((req, res, next) => {
    // Skip HTTPS enforcement in development
    if (process.env.NODE_ENV === 'development') {
      return next();
    }

    // Check if request is secure (HTTPS)
    const isSecure = req.secure || 
                     (req.headers && req.headers['x-forwarded-proto'] === 'https') ||
                     req.connection?.encrypted;

    if (!isSecure) {
      // Redirect to HTTPS
      const httpsUrl = `https://${req.get('host')}${req.url}`;
      return res.redirect(301, httpsUrl);
    }

    next();
  });
};

/**
 * Security headers middleware - allows iframe embedding from SSO portal and registered apps
 */
const securityHeaders = (app) => {
  app.use(async (req, res, next) => {
    // Remove server information
    res.removeHeader('X-Powered-By');
    
    // Build allowed origins for iframe embedding
    const allowedOrigins = new Set();
    
    // Add SSO portal origin (frontend origin)
    const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5175';
    if (FRONTEND_ORIGIN) {
      try {
        const frontendUrl = new URL(FRONTEND_ORIGIN);
        allowedOrigins.add(frontendUrl.origin);
      } catch (e) {
        // Invalid URL, skip
      }
    }
    
    // Add development origins
    if (process.env.NODE_ENV === 'development') {
      allowedOrigins.add('http://localhost:5173');
      allowedOrigins.add('http://localhost:5174');
      allowedOrigins.add('http://localhost:5175');
      allowedOrigins.add('http://127.0.0.1:5173');
      allowedOrigins.add('http://127.0.0.1:5174');
      allowedOrigins.add('http://127.0.0.1:5175');
    }
    
    // Add production SSO portal origin
    if (process.env.NODE_ENV === 'production') {
      const CORS_ORIGINS = process.env.CORS_ORIGINS ? 
        process.env.CORS_ORIGINS.split(',').map(origin => origin.trim()) : [];
      CORS_ORIGINS.forEach(origin => {
        try {
          const url = new URL(origin);
          allowedOrigins.add(url.origin);
        } catch (e) {
          // Invalid URL, skip
        }
      });
      
      // Dynamically add registered app origins from database
      try {
        const App = require('../models/App');
        const apps = await App.find({ isActive: true }).select('appUrl ssoCallbackUrl');
        
        for (const app of apps) {
          if (app.appUrl) {
            try {
              const appUrlObj = new URL(app.appUrl);
              allowedOrigins.add(appUrlObj.origin);
            } catch (e) {
              // Invalid URL, skip
            }
          }
          if (app.ssoCallbackUrl) {
            try {
              const callbackUrlObj = new URL(app.ssoCallbackUrl);
              allowedOrigins.add(callbackUrlObj.origin);
            } catch (e) {
              // Invalid URL, skip
            }
          }
        }
      } catch (error) {
        console.warn('Error fetching app URLs for iframe embedding:', error.message);
      }
    }
    
    // Convert Set to array for CSP
    const frameAncestors = Array.from(allowedOrigins);
    
    // Add security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Remove X-Frame-Options to allow iframe embedding (CSP frame-ancestors will handle it)
    res.removeHeader('X-Frame-Options');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    
    // Build CSP with frame-ancestors to allow embedding
    const cspDirectives = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https:",
      "connect-src 'self'",
      "frame-src 'self' http://localhost:* https://*",
      `frame-ancestors ${frameAncestors.length > 0 ? frameAncestors.join(' ') : "'self'"}`,
      "object-src 'none'"
    ];
    
    res.setHeader('Content-Security-Policy', cspDirectives.join('; '));

    next();
  });
};

/**
 * Request sanitization middleware
 */
const sanitizeRequest = (app) => {
  app.use((req, res, next) => {
    // Remove any potentially dangerous characters from request body
    if (req.body && typeof req.body === 'object') {
      sanitizeObject(req.body);
    }

    // Remove any potentially dangerous characters from query parameters
    if (req.query && typeof req.query === 'object') {
      sanitizeObject(req.query);
    }

    next();
  });
};

/**
 * Recursively sanitize object properties
 */
const sanitizeObject = (obj) => {
  for (const key in obj) {
    if (typeof obj[key] === 'string') {
      // Remove potentially dangerous characters
      obj[key] = obj[key]
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
        .replace(/javascript:/gi, '')
        .replace(/on\w+\s*=/gi, '');
    } else if (typeof obj[key] === 'object' && obj[key] !== null) {
      sanitizeObject(obj[key]);
    }
  }
};

/**
 * API key validation middleware for external applications
 */
const validateApiKey = (req, res, next) => {
  const apiKey = req.headers['x-api-key'] || req.query.api_key;
  
  // Skip validation for internal routes or if no API key is required
  if (req.path.startsWith('/api/auth/') && !req.path.includes('/external/')) {
    return next();
  }

  // Validate API key if provided
  if (apiKey) {
    const validApiKeys = process.env.API_KEYS ? process.env.API_KEYS.split(',') : [];
    
    if (!validApiKeys.includes(apiKey)) {
      return res.status(401).json({
        error: 'Invalid API key',
        message: 'The provided API key is not valid'
      });
    }
  }

  next();
};

/**
 * Request logging for security monitoring
 */
const securityLogging = (app) => {
  app.use((req, res, next) => {
    const startTime = Date.now();
    
    res.on('finish', () => {
      const duration = Date.now() - startTime;
      const logData = {
        timestamp: new Date().toISOString(),
        method: req.method,
        url: req.url,
        statusCode: res.statusCode,
        duration: `${duration}ms`,
        userAgent: req.get('User-Agent'),
        ip: req.ip || req.connection.remoteAddress,
        userId: req.user?.id || 'anonymous'
      };

      // Log suspicious activities
      if (res.statusCode >= 400 || duration > 5000) {
        console.warn('⚠️ Suspicious request detected:', logData);
      }

      // Log security-related events
      if (res.statusCode === 401 || res.statusCode === 403) {
        console.warn('🔒 Security event:', logData);
      }
    });

    next();
  });
};

module.exports = {
  securityMiddleware,
  httpsEnforcement,
  securityHeaders,
  sanitizeRequest,
  validateApiKey,
  securityLogging
};