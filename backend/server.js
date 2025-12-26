const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const helmet = require('helmet');
const csurf = require('csurf');
const compression = require('compression');
const morgan = require('morgan');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const { 
  securityMiddleware, 
  httpsEnforcement, 
  securityHeaders, 
  sanitizeRequest, 
  securityLogging 
} = require('./src/middleware/security');

const authRoutes = require('./src/routes/auth');
const appsRoutes = require('./src/routes/apps');
const usersRoutes = require('./src/routes/users');
const notificationsRoutes = require('./src/routes/notifications');
const ssoRoutes = require('./src/routes/sso');
const autoLoginRoutes = require('./src/routes/autoLogin');
const oauthClientRoutes = require('./src/routes/oauthClients');

const app = express();
const server = http.createServer(app);

// Trust proxy for accurate IP addresses behind reverse proxy
app.set('trust proxy', 1);

// Create logs directory if it doesn't exist
const logsDir = path.join(__dirname, '../logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

// Security middleware to mask sensitive data in logs
app.use((req, res, next) => {
  // Mask JWT tokens in request body and query parameters
  if (req.body) {
    const maskedBody = { ...req.body };
    if (maskedBody.sso_token) maskedBody.sso_token = '[MASKED]';
    if (maskedBody.token) maskedBody.token = '[MASKED]';
    if (maskedBody.password) maskedBody.password = '[MASKED]';
    req.maskedBody = maskedBody;
  }
  
  if (req.query) {
    const maskedQuery = { ...req.query };
    if (maskedQuery.sso_token) maskedQuery.sso_token = '[MASKED]';
    if (maskedQuery.token) maskedQuery.token = '[MASKED]';
    req.maskedQuery = maskedQuery;
  }
  
  next();
});

// Logging middleware
if (process.env.NODE_ENV === 'production') {
  // Production logging to file
  const accessLogStream = fs.createWriteStream(path.join(logsDir, 'access.log'), { flags: 'a' });
  app.use(morgan('combined', { stream: accessLogStream }));
} else {
  // Development logging to console
  app.use(morgan('dev'));
}

// Compression middleware
app.use(compression());

// Apply security middleware
securityMiddleware(app);
httpsEnforcement(app);
securityHeaders(app);
sanitizeRequest(app);
securityLogging(app);

// CRITICAL SECURITY: Rate limiting re-implemented for brute-force protection
const { apiLimiter } = require('./src/middleware/rateLimiter');
app.use('/api/', apiLimiter);


// --- START OF CORRECTED CODE BLOCK ---

// CORS configuration
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5175';
const CORS_ORIGINS = process.env.CORS_ORIGINS ? 
  process.env.CORS_ORIGINS.split(',').map(origin => origin.trim()) : 
  process.env.NODE_ENV === 'development' ? [
    'http://localhost:5175',
    'http://127.0.0.1:5175',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://192.168.10.183:5175', // Network IP for development
    'http://192.168.1.100:5175',  // Common home network IP
    'http://10.0.0.100:5175'      // Common office network IP
  ] : [
    'https://sso.bylinelms.com'
  ];

// Dynamic CORS origin function to support registered app URLs
const corsOriginFunction = async (origin, callback) => {
  // Allow requests with no origin (e.g., mobile apps, Postman)
  if (!origin) {
    return callback(null, true);
  }
  
  // In development mode, be more permissive
  if (process.env.NODE_ENV === 'development') {
    // Allow localhost on any port
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
      console.log(`✅ CORS: Allowing development origin: ${origin}`);
      return callback(null, true);
    }
  }
  
  // Check if origin is in the predefined allowed list
  if (CORS_ORIGINS.includes(origin)) {
    console.log(`✅ CORS: Allowing predefined origin: ${origin}`);
    return callback(null, true);
  }
  
  // In production, dynamically check registered app URLs from the database
  if (process.env.NODE_ENV === 'production') {
    try {
      const App = require('./src/models/App');
      
      // Fetch all active applications with only the URL fields for performance
      const apps = await App.find({ 
        isActive: true 
      }).select('appUrl ssoCallbackUrl');
      
      // Initialize a Set to store allowed origins
      const allowedOrigins = new Set();
      
      // Iterate over active applications
      for (const app of apps) {
        // Parse appUrl if valid
        if (app.appUrl) {
          try {
            const appUrlObj = new URL(app.appUrl);
            allowedOrigins.add(appUrlObj.origin);
          } catch (error) {
            // Invalid URL in database, skip silently
            console.warn(`Invalid appUrl in database for app ${app._id}: ${app.appUrl}`);
          }
        }
        
        // Parse ssoCallbackUrl if valid
        if (app.ssoCallbackUrl) {
          try {
            const callbackUrlObj = new URL(app.ssoCallbackUrl);
            allowedOrigins.add(callbackUrlObj.origin);
          } catch (error) {
            // Invalid URL in database, skip silently
            console.warn(`Invalid ssoCallbackUrl in database for app ${app._id}: ${app.ssoCallbackUrl}`);
          }
        }
      }
      
      // Check if the origin exists in our Set of allowed origins
      if (allowedOrigins.has(origin)) {
        return callback(null, true);
      }
    } catch (error) {
      console.warn('Error checking app URLs for CORS:', error.message);
    }
  }
  
  // If not found in any list, reject the origin
  console.log(`❌ CORS: Rejecting origin: ${origin}`);
  console.log(`❌ CORS: Allowed origins: ${CORS_ORIGINS.join(', ')}`);
  return callback(new Error('Not allowed by CORS'));
};

const corsOptions = {
  origin: corsOriginFunction,
  credentials: true, // Allows cookies to be sent
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposedHeaders: ['Authorization'],
  optionsSuccessStatus: 200
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions)); // Enable preflight for all routes

// Note: Iframe embedding support is now handled in securityHeaders middleware
// which dynamically allows origins from SSO portal and registered apps

// Log CORS configuration for debugging
console.log(`🌐 CORS configured for origins: ${CORS_ORIGINS.join(', ')}`);

// --- END OF CORRECTED CODE BLOCK ---

// WebSocket configuration
const io = new Server(server, {
  cors: {
    origin: CORS_ORIGINS,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Store io instance in app for use in controllers
app.set('io', io);

// WebSocket authentication middleware
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');
    
    if (!token) {
      return next(new Error('Authentication token required'));
    }

    // Validate token (simplified version - you might want to use the full auth middleware)
    const jwt = require('jsonwebtoken');
    const jwtKeyManager = require('./src/utils/jwtKeys');
    
    const decoded = jwt.verify(token, jwtKeyManager.getPublicKey(), {
      algorithms: ['RS256'],
      issuer: 'sso-portal',
      audience: 'sso-apps'
    });

    const User = require('./src/models/User');
    const user = await User.findById(decoded.sub);
    
    if (!user || !user.isActive) {
      return next(new Error('User not found or inactive'));
    }

    socket.userId = user._id.toString();
    socket.user = {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role
    };

    next();
  } catch (error) {
    next(new Error('Authentication failed'));
  }
});

// WebSocket connection handling
io.on('connection', (socket) => {
  console.log(`🔌 User connected via WebSocket: ${socket.user.name} (${socket.user.email})`);
  
  // Join user-specific room
  socket.join(`user_${socket.userId}`);
  
  // Join admin room if user is admin
  if (socket.user.role === 'admin') {
    socket.join('admin');
  }

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log(`🔌 User disconnected: ${socket.user.name}`);
  });

  // Handle notification read events
  socket.on('notification_read', async (data) => {
    try {
      const Notification = require('./src/models/Notification');
      const notification = await Notification.findOne({ 
        _id: data.notificationId, 
        userId: socket.userId 
      });
      
      if (notification) {
        await notification.markAsRead();
        socket.emit('notification_updated', {
          id: notification._id,
          read: true
        });
      }
    } catch (error) {
      socket.emit('error', { message: 'Failed to mark notification as read' });
    }
  });
});

console.log('🔌 WebSocket server configured');

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Request logging middleware for debugging
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    console.log(`📥 ${req.method} ${req.path} (${req.originalUrl}) - Cookies: ${Object.keys(req.cookies || {}).join(', ') || 'none'}, Auth Header: ${req.headers.authorization ? 'present' : 'none'}`);
    console.log(`   Full URL: ${req.protocol}://${req.get('host')}${req.originalUrl}`);
  }
  next();
});

// Well-known JWKS endpoint for OAuth2/OpenID Connect compatibility
// MUST be placed BEFORE CSRF middleware to ensure public access
app.get('/.well-known/jwks.json', async (req, res) => {
  try {
    console.log('[JWKS] Request received for /.well-known/jwks.json');
    console.log('[JWKS] Request details:', {
      method: req.method,
      path: req.path,
      url: req.url,
      origin: req.get('origin'),
      userAgent: req.get('user-agent')
    });
    
    const jwtKeyManager = require('./src/utils/jwtKeys');
    const jwks = await jwtKeyManager.getJWKS();
    
    // Validate JWKS structure
    if (!jwks || !jwks.keys || !Array.isArray(jwks.keys) || jwks.keys.length === 0) {
      throw new Error('JWKS generation returned invalid structure or no keys');
    }
    
    // Set proper headers for JWKS
    // IMPORTANT: Reduced cache time and added cache-busting headers for hosted-to-hosted scenarios
    res.set({
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300, must-revalidate', // Cache for 5 minutes, must revalidate
      'Access-Control-Allow-Origin': '*', // Allow CORS for JWKS discovery
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Credentials': 'false',
      'X-Content-Type-Options': 'nosniff',
      'Vary': 'Origin' // Ensure proper caching behavior with CORS
    });
    
    console.log('[JWKS] Successfully served JWKS with', jwks.keys.length, 'keys');
    console.log('[JWKS] Key IDs:', jwks.keys.map(k => k.kid).join(', '));
    console.log('[JWKS] Request origin:', req.get('origin') || 'none');
    console.log('[JWKS] Request referer:', req.get('referer') || 'none');
    
    // Log first key details (without exposing full key)
    if (jwks.keys.length > 0) {
      const firstKey = jwks.keys[0];
      console.log('[JWKS] First key details:', {
        kid: firstKey.kid,
        kty: firstKey.kty,
        alg: firstKey.alg,
        use: firstKey.use,
        n_length: firstKey.n?.length || 0,
        e: firstKey.e
      });
    }
    
    res.status(200).json(jwks);
  } catch (error) {
    console.error('[JWKS] Error serving JWKS:', error.message);
    console.error('[JWKS] Error stack:', error.stack);
    
    // Return a proper error response instead of crashing
    res.set({
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    
    res.status(500).json({ 
      error: 'JWKS service temporarily unavailable',
      message: 'Failed to generate JSON Web Key Set',
      timestamp: new Date().toISOString()
    });
  }
});

// Handle OPTIONS for JWKS endpoint (CORS preflight)
app.options('/.well-known/jwks.json', (req, res) => {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400' // 24 hours
  });
  res.status(204).end();
});

// CSRF protection (skip for API routes that use JWT and well-known endpoints)
const csrfProtection = csurf({ 
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict'
  },
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS']
});

// Apply CSRF to non-API routes only, but skip well-known endpoints
app.use((req, res, next) => {
  // Skip CSRF for API routes
  if (req.path.startsWith('/api/')) {
    return next();
  }
  // Skip CSRF for well-known endpoints (JWKS, OpenID Connect, etc.)
  if (req.path.startsWith('/.well-known/')) {
    return next();
  }
  // Skip CSRF for health check and other public endpoints
  if (req.path === '/health' || req.path === '/metrics') {
    return next();
  }
  return csrfProtection(req, res, next);
});

// Routes
console.log('🔗 Registering API routes...');

// Verify routes are loaded
if (!authRoutes) {
  console.error('❌ ERROR: authRoutes is not loaded!');
  process.exit(1);
} else {
  console.log('✅ authRoutes loaded successfully');
}

// Add middleware to log all requests to /api/auth before routing
app.use('/api/auth', (req, res, next) => {
  console.log(`🔍 Incoming /api/auth request: ${req.method} ${req.path}`);
  console.log(`   Original URL: ${req.originalUrl}`);
  console.log(`   Base URL: ${req.baseUrl}`);
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/apps', appsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/sso', ssoRoutes);
app.use('/api/auto-login', autoLoginRoutes);
app.use('/api/oauth', oauthClientRoutes);

// PHASE 4: User session management routes
const userSessionsRoutes = require('./src/routes/userSessions');
app.use('/api/sessions', userSessionsRoutes);

// OAuth 2.0 / OpenID Connect routes (mounted at root for standard endpoints)
const oauthRoutes = require('./src/routes/oauth');
app.use('/', oauthRoutes);

// Log all registered routes for debugging
console.log('✅ API routes registered successfully');
console.log('📋 Registered routes:');
console.log('   - /api/auth/*');
console.log('   - /api/apps/*');
console.log('   - /api/users/*');
console.log('   - /api/notifications/*');
console.log('   - /api/sso/*');
console.log('   - /api/auto-login/*');
console.log('   - /.well-known/jwks.json (JWKS endpoint)');

// Connectivity test endpoint for hosted-to-hosted SSO verification
app.get('/api/sso/connectivity-test', async (req, res) => {
  try {
    const requestOrigin = req.get('origin') || 'none';
    const requestReferer = req.get('referer') || 'none';
    const requestIP = req.ip || req.connection.remoteAddress || 'unknown';
    
    console.log('[ConnectivityTest] Request received');
    console.log('[ConnectivityTest] Request details:', {
      origin: requestOrigin,
      referer: requestReferer,
      ip: requestIP,
      host: req.get('host'),
      'x-forwarded-for': req.get('x-forwarded-for'),
      userAgent: req.get('user-agent')
    });
    
    // Test JWKS accessibility
    let jwksAccessible = false;
    let jwksError = null;
    try {
      const jwtKeyManager = require('./src/utils/jwtKeys');
      const jwks = await jwtKeyManager.getJWKS();
      jwksAccessible = jwks && jwks.keys && jwks.keys.length > 0;
    } catch (error) {
      jwksError = error.message;
    }
    
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    
    res.json({
      success: true,
      message: 'SSO portal is accessible',
      timestamp: new Date().toISOString(),
      requestInfo: {
        origin: requestOrigin,
        referer: requestReferer,
        ip: requestIP,
        host: req.get('host')
      },
      jwks: {
        accessible: jwksAccessible,
        error: jwksError,
        endpoint: 'https://sso.bylinelms.com/api/auth/jwks'
      },
      endpoints: {
        jwks: 'https://sso.bylinelms.com/api/auth/jwks',
        wellKnown: 'https://sso.bylinelms.com/.well-known/jwks.json',
        diagnostic: 'https://sso.bylinelms.com/api/sso/diagnostic'
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

app.options('/api/sso/connectivity-test', (req, res) => {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  });
  res.status(204).end();
});

// Current Active Key endpoint - shows which key is currently being used for signing
app.get('/api/sso/active-key', async (req, res) => {
  try {
    const jwtKeyManager = require('./src/utils/jwtKeys');
    const activeKeyId = jwtKeyManager.getKeyId();
    const keyInfo = jwtKeyManager.getKeyInfo(activeKeyId);
    
    // Get JWKS to verify key is included
    let inJWKS = false;
    try {
      const jwks = await jwtKeyManager.getJWKS();
      inJWKS = jwks.keys.some(k => k.kid === activeKeyId);
    } catch (error) {
      console.error('Error checking JWKS:', error);
    }
    
    res.json({
      activeKeyId,
      keyInfo,
      inJWKS,
      message: 'This is the key currently used for signing new SSO tokens',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      error: 'Failed to get active key',
      message: error.message
    });
  }
});

// Diagnostic endpoint to check if a specific key is in JWKS
app.get('/api/sso/check-key/:keyId', async (req, res) => {
  try {
    const { keyId } = req.params;
    const jwtKeyManager = require('./src/utils/jwtKeys');
    
    console.log(`[KeyCheck] Checking key: ${keyId}`);
    
    // Check if key exists on disk
    const existsOnDisk = jwtKeyManager.keyExistsOnDisk(keyId);
    
    // Check if key is in memory
    const inMemory = jwtKeyManager.getAvailableKeyIds().includes(keyId);
    
    // Get key info if in memory
    let keyInfo = null;
    if (inMemory) {
      try {
        keyInfo = jwtKeyManager.getKeyInfo(keyId);
      } catch (error) {
        console.warn(`[KeyCheck] Could not get key info: ${error.message}`);
      }
    }
    
    // Check if key is in JWKS
    let inJWKS = false;
    let jwksKeyDetails = null;
    try {
      const jwks = await jwtKeyManager.getJWKS();
      const jwksKey = jwks.keys.find(k => k.kid === keyId);
      if (jwksKey) {
        inJWKS = true;
        jwksKeyDetails = {
          kid: jwksKey.kid,
          kty: jwksKey.kty,
          alg: jwksKey.alg,
          use: jwksKey.use,
          hasN: !!jwksKey.n,
          hasE: !!jwksKey.e,
          nLength: jwksKey.n?.length || 0
        };
      }
    } catch (error) {
      console.error(`[KeyCheck] Error checking JWKS: ${error.message}`);
    }
    
    // Get all keys in JWKS for reference
    let allJWKSKeys = [];
    try {
      const jwks = await jwtKeyManager.getJWKS();
      allJWKSKeys = jwks.keys.map(k => k.kid);
    } catch (error) {
      console.error(`[KeyCheck] Error getting JWKS keys: ${error.message}`);
    }
    
    // Try to load key from disk if it exists but not in memory
    if (existsOnDisk && !inMemory) {
      console.log(`[KeyCheck] Key exists on disk but not in memory - attempting to load...`);
      try {
        // Force JWKS generation which will load keys from disk
        await jwtKeyManager.getJWKS();
        // Check again if it's now in memory
        const nowInMemory = jwtKeyManager.getAvailableKeyIds().includes(keyId);
        if (nowInMemory) {
          console.log(`[KeyCheck] ✅ Key successfully loaded from disk`);
          keyInfo = jwtKeyManager.getKeyInfo(keyId);
        }
      } catch (error) {
        console.error(`[KeyCheck] Failed to load key from disk: ${error.message}`);
      }
    }
    
    res.json({
      keyId,
      existsOnDisk,
      inMemory: jwtKeyManager.getAvailableKeyIds().includes(keyId),
      inJWKS,
      keyInfo,
      jwksKeyDetails,
      allKeysInJWKS: allJWKSKeys,
      totalKeysInJWKS: allJWKSKeys.length,
      recommendation: !existsOnDisk 
        ? 'Key does not exist on disk. It may have been deleted or never created.'
        : !inMemory
        ? 'Key exists on disk but not loaded in memory. Server may need to be restarted or JWKS endpoint called to load it.'
        : !inJWKS
        ? 'Key is in memory but not in JWKS. Check if key is expired or there was an error converting it to JWK format.'
        : 'Key is present in JWKS and should be validatable.',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      error: 'Failed to check key',
      message: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// Key Status endpoint - check if a specific key exists
app.get('/api/sso/key-status/:keyId', async (req, res) => {
  try {
    const { keyId } = req.params;
    const jwtKeyManager = require('./src/utils/jwtKeys');
    
    const keyInfo = jwtKeyManager.getKeyInfo(keyId);
    const existsOnDisk = jwtKeyManager.keyExistsOnDisk(keyId);
    const inMemory = jwtKeyManager.getAvailableKeyIds().includes(keyId);
    
    // Try to get JWKS to see if key is included
    let inJWKS = false;
    try {
      const jwks = await jwtKeyManager.getJWKS();
      inJWKS = jwks.keys.some(k => k.kid === keyId);
    } catch (error) {
      console.error('Error checking JWKS:', error);
    }
    
    res.json({
      keyId,
      existsOnDisk,
      existsInMemory: inMemory,
      inJWKS,
      keyInfo: keyInfo || {
        message: 'Key not found in system',
        existsOnDisk,
        existsInMemory: inMemory
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      error: 'Failed to check key status',
      message: error.message
    });
  }
});

// Token Key Check endpoint - decode token and check if its key is in JWKS
app.post('/api/sso/check-token-key', async (req, res) => {
  try {
    const { token, sso_token } = req.body;
    const tokenToCheck = token || sso_token;
    
    if (!tokenToCheck) {
      return res.status(400).json({
        error: 'Token required',
        message: 'Please provide a token or sso_token in the request body'
      });
    }
    
    const jwt = require('jsonwebtoken');
    const jwtKeyManager = require('./src/utils/jwtKeys');
    
    // Decode token to get kid
    let decoded;
    try {
      decoded = jwt.decode(tokenToCheck, { complete: true });
    } catch (error) {
      return res.status(400).json({
        error: 'Invalid token format',
        message: error.message
      });
    }
    
    if (!decoded || !decoded.header || !decoded.header.kid) {
      return res.status(400).json({
        error: 'Token missing key ID',
        message: 'Token header does not contain a kid (key ID)'
      });
    }
    
    const tokenKid = decoded.header.kid;
    
    // Get JWKS
    const jwks = await jwtKeyManager.getJWKS();
    const keyInJWKS = jwks.keys.some(k => k.kid === tokenKid);
    
    // Get detailed key information
    const existsOnDisk = jwtKeyManager.keyExistsOnDisk(tokenKid);
    const inMemory = jwtKeyManager.getAvailableKeyIds().includes(tokenKid);
    const keyInfo = jwtKeyManager.getKeyInfo(tokenKid);
    
    // Check token expiration
    const isExpired = decoded.payload?.exp ? decoded.payload.exp < Date.now() / 1000 : null;
    const expiresAt = decoded.payload?.exp ? new Date(decoded.payload.exp * 1000).toISOString() : null;
    const issuedAt = decoded.payload?.iat ? new Date(decoded.payload.iat * 1000).toISOString() : null;
    
    const result = {
      tokenKid,
      keyInJWKS,
      existsOnDisk,
      inMemory,
      keyInfo,
      tokenInfo: {
        issuedAt,
        expiresAt,
        isExpired,
        issuer: decoded.payload?.iss,
        audience: decoded.payload?.aud,
        appName: decoded.payload?.appName,
        email: decoded.payload?.email || decoded.payload?.appEmail
      },
      jwksKeys: jwks.keys.map(k => k.kid),
      allKeysOnDisk: jwtKeyManager.getAllKeyIdsOnDisk(),
      allKeysInMemory: jwtKeyManager.getAvailableKeyIds(),
      recommendation: !existsOnDisk
        ? 'Key does not exist on disk. The key may have been deleted or the token is from a different SSO instance.'
        : !inMemory
        ? 'Key exists on disk but not loaded in memory. The server may need to be restarted, or call /api/sso/reload-keys to force reload.'
        : !keyInJWKS
        ? 'Key is in memory but not in JWKS. This is a critical error - the key should be included. Check server logs for conversion errors.'
        : 'Key is present in JWKS and should be validatable.',
      timestamp: new Date().toISOString()
    };
    
    if (!keyInJWKS) {
      res.status(200).json({
        ...result,
        error: 'KEY_NOT_IN_JWKS',
        message: `Token's key ${tokenKid} is not in JWKS. This will cause validation failures.`
      });
    } else {
      res.json(result);
    }
  } catch (error) {
    res.status(500).json({
      error: 'Failed to check token key',
      message: error.message
    });
  }
});

// Force reload keys from disk endpoint
app.post('/api/sso/reload-keys', async (req, res) => {
  try {
    const jwtKeyManager = require('./src/utils/jwtKeys');
    
    console.log('[ReloadKeys] Force reloading all keys from disk...');
    
    // Get all keys on disk
    const keysOnDisk = jwtKeyManager.getAllKeyIdsOnDisk();
    const keysInMemoryBefore = jwtKeyManager.getAvailableKeyIds();
    
    // Force reload by calling getJWKS which will load missing keys
    const jwks = await jwtKeyManager.getJWKS();
    
    const keysInMemoryAfter = jwtKeyManager.getAvailableKeyIds();
    const newlyLoaded = keysInMemoryAfter.filter(kid => !keysInMemoryBefore.includes(kid));
    
    res.json({
      success: true,
      message: 'Keys reloaded from disk',
      keysOnDisk: keysOnDisk.length,
      keysInMemoryBefore: keysInMemoryBefore.length,
      keysInMemoryAfter: keysInMemoryAfter.length,
      newlyLoaded,
      jwksKeys: jwks.keys.map(k => k.kid),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      error: 'Failed to reload keys',
      message: error.message
    });
  }
});

// SSO Diagnostic endpoint - helps debug SSO token issues
app.get('/api/sso/diagnostic', async (req, res) => {
  try {
    const ssoToken = req.query.token || req.query.sso_token;
    const jwtKeyManager = require('./src/utils/jwtKeys');
    
    const diagnostic = {
      timestamp: new Date().toISOString(),
      jwksEndpoints: {
        standard: 'https://sso.bylinelms.com/.well-known/jwks.json',
        api: 'https://sso.bylinelms.com/api/auth/jwks'
      },
      jwksAccessible: false,
      tokenProvided: !!ssoToken,
      tokenInfo: null,
      validationResult: null,
      availableKeys: [],
      allKeys: []
    };
    
    // Check JWKS endpoint
    try {
      const jwks = await jwtKeyManager.getJWKS();
      diagnostic.jwksAccessible = true;
      diagnostic.availableKeys = jwks.keys.map(k => ({
        kid: k.kid,
        kty: k.kty,
        alg: k.alg,
        use: k.use
      }));
      
      // Get all keys (including inactive) for comparison
      const allKeyIds = jwtKeyManager.getAvailableKeyIds();
      const allKeysOnDisk = jwtKeyManager.getAllKeyIdsOnDisk();
      diagnostic.allKeys = allKeyIds;
      diagnostic.allKeysOnDisk = allKeysOnDisk;
      diagnostic.keysNotInMemory = allKeysOnDisk.filter(kid => !allKeyIds.includes(kid));
    } catch (error) {
      diagnostic.jwksError = error.message;
    }
    
    // If token provided, try to decode and validate
    if (ssoToken) {
      try {
        const jwt = require('jsonwebtoken');
        const decoded = jwt.decode(ssoToken, { complete: true });
        const tokenKid = decoded?.header?.kid;
        
        diagnostic.tokenInfo = {
          header: decoded?.header || null,
          tokenKid: tokenKid,
          kidInJWKS: diagnostic.availableKeys.some(k => k.kid === tokenKid),
          payload: decoded ? {
            sub: decoded.payload.sub,
            iss: decoded.payload.iss,
            aud: decoded.payload.aud,
            exp: decoded.payload.exp,
            iat: decoded.payload.iat,
            email: decoded.payload.email,
            name: decoded.payload.name,
            employeeId: decoded.payload.employeeId,
            appId: decoded.payload.appId,
            appName: decoded.payload.appName
          } : null,
          expired: decoded?.payload?.exp ? decoded.payload.exp < Date.now() / 1000 : null
        };
        
        // Try to validate
        if (tokenKid) {
          // Check key information
          const keyInfo = jwtKeyManager.getKeyInfo(tokenKid);
          diagnostic.keyInfo = keyInfo;
          
          try {
            const publicKey = jwtKeyManager.getPublicKey(tokenKid);
            const verified = jwt.verify(ssoToken, publicKey, {
              algorithms: ['RS256'],
              issuer: 'sso-portal',
              audience: (aud) => aud === 'sso-apps' || typeof aud === 'string'
            });
            
            diagnostic.validationResult = {
              valid: true,
              message: 'Token is valid',
              keyId: tokenKid
            };
          } catch (validationError) {
            const keyExistsInMemory = diagnostic.allKeys.includes(tokenKid);
            const keyExistsOnDisk = jwtKeyManager.keyExistsOnDisk(tokenKid);
            const keyInJWKS = diagnostic.availableKeys.some(k => k.kid === tokenKid);
            
            diagnostic.validationResult = {
              valid: false,
              error: validationError.name,
              message: validationError.message,
              keyId: tokenKid,
              keyExistsInMemory: keyExistsInMemory,
              keyExistsOnDisk: keyExistsOnDisk,
              keyInJWKS: keyInJWKS,
              keyInfo: keyInfo
            };
            
            // If key exists on disk but not in memory, suggest reloading
            if (keyExistsOnDisk && !keyExistsInMemory) {
              diagnostic.validationResult.suggestion = 'Key exists on disk but not loaded in memory. Server may need to be restarted to load the key.';
            }
          }
        } else {
          diagnostic.validationResult = {
            valid: false,
            error: 'MISSING_KID',
            message: 'Token header missing key ID (kid)'
          };
        }
      } catch (error) {
        diagnostic.tokenError = error.message;
      }
    }
    
    res.json(diagnostic);
  } catch (error) {
    res.status(500).json({
      error: 'Diagnostic failed',
      message: error.message
    });
  }
});

// Health check endpoint with detailed system information
app.get('/health', (req, res) => {
  const healthCheck = {
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    version: process.env.APP_VERSION || '2.0.0',
    memory: {
      used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + ' MB',
      total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024) + ' MB'
    },
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    routes: {
      auth: '/api/auth',
      apps: '/api/apps',
      users: '/api/users',
      notifications: '/api/notifications',
      sso: '/api/sso',
      autoLogin: '/api/auto-login'
    }
  };
  
  res.status(200).json(healthCheck);
});

// Route listing endpoint for debugging
app.get('/api/routes', (req, res) => {
  res.json({
    message: 'Available API routes',
    routes: {
      auth: {
        test: 'GET /api/auth/test',
        login: 'POST /api/auth/login',
        register: 'POST /api/auth/register',
        me: 'GET /api/auth/me',
        refresh: 'POST /api/auth/refresh',
        logout: 'POST /api/auth/logout',
        userinfo: 'GET /api/auth/userinfo',
        validate: 'POST /api/auth/validate'
      },
      apps: '/api/apps/*',
      users: '/api/users/*',
      notifications: '/api/notifications/*',
      sso: '/api/sso/*',
      autoLogin: '/api/auto-login/*'
    },
    timestamp: new Date().toISOString()
  });
});

// Favicon endpoint to prevent 404 errors
app.get('/favicon.ico', (req, res) => {
  res.status(204).end(); // No content
});

// Metrics endpoint for monitoring
app.get('/metrics', (req, res) => {
  if (process.env.ENABLE_METRICS !== 'true') {
    return res.status(404).json({ error: 'Metrics not enabled' });
  }
  
  const metrics = {
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    cpu: process.cpuUsage(),
    database: {
      readyState: mongoose.connection.readyState,
      host: mongoose.connection.host,
      port: mongoose.connection.port,
      name: mongoose.connection.name
    }
  };
  
  res.status(200).json(metrics);
});

// Enhanced global error handling middleware
app.use((err, req, res, next) => {
  const timestamp = new Date().toISOString();
  const errorId = Math.random().toString(36).substr(2, 9);
  
  // Log error details
  const errorLog = {
    timestamp,
    errorId,
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.id || 'anonymous'
  };
  
  console.error(`[${errorId}] ${err.message}`, err.stack);
  
  // Log to file in production
  if (process.env.NODE_ENV === 'production') {
    const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
    errorLogStream.write(`${JSON.stringify(errorLog)}\n`);
  }
  
  // Handle specific error types
  if (err.name === 'ValidationError') {
    return res.status(400).json({ 
      error: 'Validation Error',
      errorId,
      details: Object.values(err.errors).map(e => e.message)
    });
  }
  
  if (err.name === 'CastError') {
    return res.status(400).json({ 
      error: 'Invalid ID format',
      errorId
    });
  }
  
  if (err.name === 'MongoError' && err.code === 11000) {
    return res.status(400).json({ 
      error: 'Duplicate field value',
      errorId
    });
  }
  
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({ 
      error: 'Invalid token',
      errorId
    });
  }
  
  if (err.name === 'TokenExpiredError') {
    return res.status(401).json({ 
      error: 'Token expired',
      errorId
    });
  }
  
  // Default error response
  const statusCode = err.status || 500;
  const response = {
    error: statusCode >= 500 ? 'Internal Server Error' : err.message,
    errorId
  };
  
  // Include stack trace in development
  if (process.env.NODE_ENV === 'development') {
    response.stack = err.stack;
  }
  
  res.status(statusCode).json(response);
});

// 404 handler - must be last
app.use('*', (req, res) => {
  console.log(`❌ 404 - Route not found: ${req.method} ${req.originalUrl}`);
  console.log(`   Path: ${req.path}`);
  console.log(`   Full URL: ${req.protocol}://${req.get('host')}${req.originalUrl}`);
  console.log(`   Registered routes: /api/auth, /api/apps, /api/users, /api/notifications, /api/sso, /api/auto-login`);
  
  // Check if it's an API route that should exist
  if (req.path.startsWith('/api/auth/')) {
    console.error(`⚠️ WARNING: API auth route not found: ${req.path}`);
    console.error(`   This might indicate a routing issue or the route is not properly registered.`);
  }
  
  res.status(404).json({ 
    message: 'Route not found',
    path: req.originalUrl,
    method: req.method,
    availableRoutes: [
      '/api/auth/test',
      '/api/auth/login',
      '/api/auth/me',
      '/api/auth/register',
      '/api/auth/refresh',
      '/health'
    ]
  });
});

// Enhanced Database Connection with retry logic
const connectDB = async () => {
  try {
    const options = {
      maxPoolSize: 10, // Maintain up to 10 socket connections
      serverSelectionTimeoutMS: 5000, // Keep trying to send operations for 5 seconds
      socketTimeoutMS: 45000, // Close sockets after 45 seconds of inactivity
      bufferCommands: false, // Disable mongoose buffering
    };
    
    // Use DB_URI if available, fallback to MONGO_URI, then MONGODB_URI
    const dbUri = process.env.DB_URI || process.env.MONGO_URI || process.env.MONGODB_URI;
    
    // **ADDED CHECK**: Ensure dbUri is defined before connecting
    if (!dbUri) {
      console.error('❌ Database connection string not found in environment variables.');
      console.error('👉 Please create a .env file in the `backend` directory and define DB_URI, MONGO_URI, or MONGODB_URI.');
      console.error('   Example: MONGO_URI=mongodb://localhost:27017/sso-portal');
      process.exit(1); // Exit the application if the database URI is missing
    }

    await mongoose.connect(dbUri, options);
    console.log('✅ MongoDB connected successfully');
    
    // Log connection details
    console.log(`📊 Database: ${mongoose.connection.name}`);
    console.log(`🌐 Host: ${mongoose.connection.host}:${mongoose.connection.port}`);
    
  } catch (error) {
    console.error('❌ MongoDB connection error:', error);
    
    // Log to file in production
    if (process.env.NODE_ENV === 'production') {
      const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
      errorLogStream.write(`${new Date().toISOString()} - MongoDB connection failed: ${error.message}\n`);
    }
    
    // Retry connection after 5 seconds
    setTimeout(connectDB, 5000);
  }
};

// Handle connection events
mongoose.connection.on('disconnected', () => {
  console.warn('⚠️ MongoDB disconnected');
});

mongoose.connection.on('reconnected', () => {
  console.log('✅ MongoDB reconnected');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ MongoDB error:', err);
});

// Connect to database
connectDB();

// Enhanced graceful shutdown
const gracefulShutdown = (signal) => {
  console.log(`\n${signal} received, shutting down gracefully...`);
  
  // Stop accepting new connections
  server.close(() => {
    console.log('HTTP server closed');
    
    // Close database connection
    mongoose.connection.close(false).then(() => {
      console.log('MongoDB connection closed');
      
      // Close log streams
      if (process.env.NODE_ENV === 'production') {
        console.log('Closing log streams...');
      }
      
      console.log('Graceful shutdown completed');
      process.exit(0);
    }).catch((err) => {
      console.error('Error closing MongoDB connection:', err);
      process.exit(1);
    });
  });
  
  // Force close after 10 seconds
  setTimeout(() => {
    console.error('Could not close connections in time, forcefully shutting down');
    process.exit(1);
  }, 10000);
};

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  
  if (process.env.NODE_ENV === 'production') {
    const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
    errorLogStream.write(`${new Date().toISOString()} - Uncaught Exception: ${err.message}\n${err.stack}\n`);
  }
  
  gracefulShutdown('UNCAUGHT_EXCEPTION');
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  
  if (process.env.NODE_ENV === 'production') {
    const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
    errorLogStream.write(`${new Date().toISOString()} - Unhandled Rejection: ${reason}\n`);
  }
  
  gracefulShutdown('UNHANDLED_REJECTION');
});

// Start server
const PORT = process.env.PORT || 3002;

// Force development mode if not explicitly set
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'development';
}
server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔗 Health check: http://localhost:${PORT}/health`);
  console.log(`📊 Metrics: http://localhost:${PORT}/metrics`);
  console.log(`📝 Logs directory: ${logsDir}`);
  console.log(`🔌 WebSocket server ready`);
});