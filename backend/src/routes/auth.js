const express = require('express');
const router = express.Router();
const { 
  register, 
  login, 
  logout, 
  getMe, 
  updateProfile, 
  changePassword,
  userinfo,
  validate,
  verify,
  ssoLogin,
  jwks,
  publicKey,
  autoLogin,
  getUserApps,
  testAutoLogin
} = require('../controllers/authController');
const { protect, requireAdmin } = require('../middleware/auth');
const { 
  validateRegistration, 
  validateLogin, 
  validateProfileUpdate, 
  validatePasswordChange 
} = require('../middleware/validation');
const { auditMiddleware } = require('../middleware/auditLog');
const { authLimiter, tokenValidationLimiter } = require('../middleware/rateLimiter');

// Logging middleware for auth routes
router.use((req, res, next) => {
  console.log(`🔗 Auth route hit: ${req.method} ${req.path} (${req.originalUrl})`);
  console.log(`   Full URL: ${req.protocol}://${req.get('host')}${req.originalUrl}`);
  next();
});

// Test endpoint to verify routing is working
router.get('/test', (req, res) => {
  res.json({ 
    message: 'Auth routes are working',
    timestamp: new Date().toISOString(),
    path: req.path,
    method: req.method
  });
});

// Public routes
router.post('/register', protect, requireAdmin, validateRegistration, auditMiddleware.userRegister, register);
// CRITICAL SECURITY: Apply rate limiting to login endpoint
router.post('/login', authLimiter, validateLogin, auditMiddleware.userLogin, login);
router.post('/sso-login', authLimiter, ssoLogin);
router.post('/logout', auditMiddleware.userLogout, logout);

// SSO/OpenID Connect endpoints
router.get('/userinfo', protect, userinfo);
// CRITICAL SECURITY: Apply rate limiting to token validation endpoints
router.get('/validate', tokenValidationLimiter, auditMiddleware.tokenValidate, validate);
router.post('/validate', tokenValidationLimiter, auditMiddleware.tokenValidate, validate);
router.get('/verify', tokenValidationLimiter, auditMiddleware.tokenValidate, verify);
router.post('/verify', tokenValidationLimiter, auditMiddleware.tokenValidate, verify);

// JWKS endpoints - MUST be public and accessible without authentication
// Primary endpoint used by attendance portal and other SSO applications
router.get('/jwks', jwks);
router.options('/jwks', (req, res) => {
  // Handle CORS preflight for JWKS endpoint
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400' // 24 hours
  });
  res.status(204).end();
});

router.get('/public-key', publicKey);

// Well-known JWKS endpoint for OAuth2/OpenID Connect compatibility
// This is the standard OAuth2/OpenID Connect endpoint location
router.get('/.well-known/jwks.json', jwks);
router.options('/.well-known/jwks.json', (req, res) => {
  // Handle CORS preflight for well-known JWKS endpoint
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400' // 24 hours
  });
  res.status(204).end();
});

// SSO Callback endpoint for external applications
router.get('/callback', (req, res) => {
  try {
    const { sso_token, return_url } = req.query;
    
    if (!sso_token) {
      return res.status(400).json({ 
        message: 'SSO token is required',
        ssoLoginUrl: `${process.env.SSO_PORTAL_URL || 'http://localhost:5000'}/login`
      });
    }

    // For now, just redirect back to the return URL with the token
    // The external app should validate the token using the /validate endpoint
    const redirectUrl = new URL(return_url || `${process.env.SSO_PORTAL_URL || 'http://localhost:5000'}/dashboard`);
    redirectUrl.searchParams.set('sso_token', sso_token);
    
    return res.redirect(redirectUrl.toString());
  } catch (error) {
    console.error('SSO callback error:', error);
    res.status(500).json({ 
      message: 'SSO callback error',
      ssoLoginUrl: `${process.env.SSO_PORTAL_URL || 'http://localhost:5000'}/login`
    });
  }
});

// Protected routes
router.get('/me', protect, getMe);
router.post('/me', protect, getMe); // Support POST for compatibility
router.put('/profile', protect, validateProfileUpdate, auditMiddleware.profileUpdate, updateProfile);
router.put('/change-password', protect, validatePasswordChange, auditMiddleware.passwordChange, changePassword);

// Auto-login and credential federation routes
router.get('/user-apps', protect, getUserApps);
router.post('/auto-login', protect, autoLogin);
router.post('/test-auto-login', protect, requireAdmin, testAutoLogin);

// Session management routes (for secure auto-login)
const sessionRoutes = require('./sessions');
router.use('/', sessionRoutes);

// Token revocation routes
const revokeRoutes = require('./revoke');
router.use('/', revokeRoutes);

module.exports = router;