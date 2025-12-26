// SSO Integration Template for Internal Applications
// This template provides a complete SSO integration solution for your internal applications

const express = require('express');
const jwt = require('jsonwebtoken');
const session = require('express-session');
const cors = require('cors');

const app = express();

// SSO Configuration
const SSO_CONFIG = {
  // SSO Portal URL - Update this to your SSO portal URL
  portalUrl: process.env.SSO_PORTAL_URL || 'http://localhost:3000',
  
  // JWT Secret - Must match the secret used by the SSO portal
  secret: process.env.SSO_JWT_SECRET || 'sso-secret-key-change-in-production',
  
  // JWT Settings
  issuer: 'sso-portal',
  audience: 'sso-apps',
  
  // Session settings
  sessionSecret: process.env.SESSION_SECRET || 'your-session-secret',
  sessionMaxAge: 24 * 60 * 60 * 1000, // 24 hours
};

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors({
  origin: [SSO_CONFIG.portalUrl],
  credentials: true
}));

// Session configuration
app.use(session({
  secret: SSO_CONFIG.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: SSO_CONFIG.sessionMaxAge
  }
}));

// SSO Authentication Middleware
function ssoAuth(req, res, next) {
  try {
    // Get token from query parameter or Authorization header
    const token = req.query.sso_token || 
                 req.headers.authorization?.replace('Bearer ', '') ||
                 req.body.sso_token;
    
    if (!token) {
      return res.status(401).json({ 
        message: 'SSO token required',
        ssoLoginUrl: `${SSO_CONFIG.portalUrl}/login`,
        error: 'MISSING_TOKEN'
      });
    }

    // Verify the SSO token
    const decoded = jwt.verify(token, SSO_CONFIG.secret, {
      issuer: SSO_CONFIG.issuer,
      audience: SSO_CONFIG.audience
    });

    // Check if token is expired
    if (decoded.exp && decoded.exp < Date.now() / 1000) {
      return res.status(401).json({ 
        message: 'SSO token expired',
        ssoLoginUrl: `${SSO_CONFIG.portalUrl}/login`,
        error: 'TOKEN_EXPIRED'
      });
    }

    // Attach user info to request
    req.ssoUser = {
      id: decoded.sub,
      username: decoded.username,
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
      appId: decoded.appId,
      appName: decoded.appName
    };

    console.log(`✅ SSO authentication successful for user: ${req.ssoUser.name} (${req.ssoUser.email})`);
    next();
  } catch (error) {
    console.error('❌ SSO authentication failed:', error.message);
    return res.status(401).json({ 
      message: 'Invalid SSO token',
      ssoLoginUrl: `${SSO_CONFIG.portalUrl}/login`,
      error: 'INVALID_TOKEN'
    });
  }
}

// SSO Login Endpoint
app.get('/sso/login', ssoAuth, (req, res) => {
  try {
    // User is authenticated via SSO
    // Create your application session here
    req.session.userId = req.ssoUser.id;
    req.session.username = req.ssoUser.username;
    req.session.email = req.ssoUser.email;
    req.session.name = req.ssoUser.name;
    req.session.role = req.ssoUser.role;
    req.session.ssoAuthenticated = true;
    
    console.log(`🔐 Session created for user: ${req.ssoUser.name}`);
    
    // Redirect to dashboard or return URL
    const returnUrl = req.query.return_url || '/dashboard';
    res.redirect(returnUrl);
  } catch (error) {
    console.error('❌ SSO login error:', error);
    res.status(500).json({ 
      message: 'SSO login failed',
      error: 'LOGIN_ERROR'
    });
  }
});

// SSO Callback Endpoint (Alternative method)
app.post('/sso/callback', ssoAuth, (req, res) => {
  try {
    // User is authenticated via SSO
    req.session.userId = req.ssoUser.id;
    req.session.username = req.ssoUser.username;
    req.session.email = req.ssoUser.email;
    req.session.name = req.ssoUser.name;
    req.session.role = req.ssoUser.role;
    req.session.ssoAuthenticated = true;
    
    console.log(`🔐 Session created for user: ${req.ssoUser.name}`);
    
    res.json({
      success: true,
      message: 'SSO authentication successful',
      user: {
        id: req.ssoUser.id,
        username: req.ssoUser.username,
        email: req.ssoUser.email,
        name: req.ssoUser.name,
        role: req.ssoUser.role
      },
      redirectUrl: req.body.return_url || '/dashboard'
    });
  } catch (error) {
    console.error('❌ SSO callback error:', error);
    res.status(500).json({ 
      success: false,
      message: 'SSO callback failed',
      error: 'CALLBACK_ERROR'
    });
  }
});

// Session Check Middleware
function requireAuth(req, res, next) {
  if (!req.session.ssoAuthenticated) {
    return res.status(401).json({ 
      message: 'Authentication required',
      ssoLoginUrl: `${SSO_CONFIG.portalUrl}/login`,
      error: 'NOT_AUTHENTICATED'
    });
  }
  next();
}

// Protected Routes
app.get('/dashboard', requireAuth, (req, res) => {
  res.json({
    message: 'Welcome to the dashboard!',
    user: {
      id: req.session.userId,
      username: req.session.username,
      email: req.session.email,
      name: req.session.name,
      role: req.session.role
    }
  });
});

// SSO Logout Endpoint
app.post('/sso/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('❌ Logout error:', err);
      return res.status(500).json({ 
        success: false,
        message: 'Logout failed',
        error: 'LOGOUT_ERROR'
      });
    }
    
    console.log('✅ User logged out successfully');
    res.json({ 
      success: true,
      message: 'Logged out successfully',
      ssoLoginUrl: `${SSO_CONFIG.portalUrl}/login`
    });
  });
});

// Health Check
app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    ssoEnabled: true,
    portalUrl: SSO_CONFIG.portalUrl
  });
});

// Error Handling
app.use((err, req, res, next) => {
  console.error('❌ Application error:', err);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
    error: process.env.NODE_ENV === 'development' ? err.message : 'SERVER_ERROR'
  });
});

// 404 Handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
    error: 'NOT_FOUND'
  });
});

// Start Server
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🚀 Application server running on port ${PORT}`);
  console.log(`🔐 SSO integration enabled`);
  console.log(`🌐 SSO Portal URL: ${SSO_CONFIG.portalUrl}`);
  console.log(`📋 SSO Endpoints:`);
  console.log(`   - GET  /sso/login - SSO login endpoint`);
  console.log(`   - POST /sso/callback - SSO callback endpoint`);
  console.log(`   - POST /sso/logout - SSO logout endpoint`);
  console.log(`   - GET  /health - Health check`);
});

module.exports = app;


