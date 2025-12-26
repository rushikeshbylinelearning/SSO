const express = require('express');
const router = express.Router();
const oauthController = require('../controllers/oauthController');
const { protect } = require('../middleware/auth');

/**
 * OAuth 2.0 / OpenID Connect Routes
 * 
 * Implements:
 * - Authorization Code Flow
 * - PKCE support
 * - OpenID Connect Discovery
 */

// OpenID Connect Discovery (public endpoint - no authentication required)
// Must be accessible for OIDC client discovery
router.get('/.well-known/openid-configuration', oauthController.openidConfiguration);
router.options('/.well-known/openid-configuration', (req, res) => {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  });
  res.status(204).end();
});

// OAuth 2.0 Authorization Endpoint
// SECURITY: Requires user authentication
// If not authenticated, redirect to login (better UX than 401)
router.get('/oauth/authorize', async (req, res, next) => {
  // Check if user is authenticated
  // Try to get token from cookies or Authorization header
  let token = req.cookies?.accessToken || 
              req.headers.authorization?.replace('Bearer ', '');
  
  if (!token) {
    // Not authenticated - redirect to login with return URL
    const loginUrl = new URL('/login', `${req.protocol}://${req.get('host')}`);
    const returnUrl = new URL(req.originalUrl, `${req.protocol}://${req.get('host')}`);
    loginUrl.searchParams.set('return_url', returnUrl.toString());
    return res.redirect(loginUrl.toString());
  }
  
  // Validate token and set req.user
  try {
    const jwt = require('jsonwebtoken');
    const jwtKeyManager = require('../utils/jwtKeys');
    const User = require('../models/User');
    
    const decodedHeader = jwt.decode(token, { complete: true });
    if (!decodedHeader || !decodedHeader.header.kid) {
      throw new Error('Invalid token format');
    }
    
    const publicKey = jwtKeyManager.getPublicKey(decodedHeader.header.kid);
    const decoded = jwt.verify(token, publicKey, {
      algorithms: ['RS256'],
      issuer: 'sso-portal',
      audience: (aud) => aud === 'sso-apps' || typeof aud === 'string',
      clockTolerance: 300
    });
    
    // Check revocation
    const RevokedToken = require('../models/RevokedToken');
    const isRevoked = await RevokedToken.isRevoked(token);
    if (isRevoked) {
      throw new Error('Token revoked');
    }
    
    // Get user
    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) {
      throw new Error('User not found or inactive');
    }
    
    // Set req.user for controller
    req.user = {
      id: user._id,
      email: user.email,
      name: user.name,
      role: user.role
    };
    
    next();
  } catch (error) {
    // Token invalid - redirect to login
    const loginUrl = new URL('/login', `${req.protocol}://${req.get('host')}`);
    const returnUrl = new URL(req.originalUrl, `${req.protocol}://${req.get('host')}`);
    loginUrl.searchParams.set('return_url', returnUrl.toString());
    return res.redirect(loginUrl.toString());
  }
}, oauthController.authorize);

// OAuth 2.0 Token Endpoint (public, but requires client authentication)
router.post('/oauth/token', oauthController.token);

module.exports = router;

