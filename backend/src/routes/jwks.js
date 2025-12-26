const express = require('express');
const jwtKeyManager = require('../utils/jwtKeys');

const router = express.Router();

/**
 * JWKS (JSON Web Key Set) endpoint handler
 * Serves the current RSA public keys in RFC 7517 JWK format
 * Used by other services (like AMS) to verify RS256 tokens
 */
const handleJWKS = async (req, res) => {
  try {
    const requestOrigin = req.get('origin') || 'none';
    const requestReferer = req.get('referer') || 'none';
    
    console.log('🔑 JWKS endpoint accessed:', req.url);
    console.log('🔑 Request details:', {
      method: req.method,
      path: req.path,
      origin: requestOrigin,
      referer: requestReferer
    });
    
    // Before generating JWKS, ensure all keys on disk are loaded
    const keysOnDisk = jwtKeyManager.getAllKeyIdsOnDisk();
    const keysInMemory = jwtKeyManager.getAvailableKeyIds();
    const missingKeys = keysOnDisk.filter(kid => !keysInMemory.includes(kid));
    
    if (missingKeys.length > 0) {
      console.log(`🔑 ⚠️ Found ${missingKeys.length} key(s) on disk not in memory: ${missingKeys.join(', ')}`);
      console.log(`🔑 Attempting to load missing keys before generating JWKS...`);
    }
    
    // Get JWKS from the key manager
    const jwks = await jwtKeyManager.getJWKS();
    
    // Validate JWKS structure
    if (!jwks || !jwks.keys || !Array.isArray(jwks.keys) || jwks.keys.length === 0) {
      throw new Error('JWKS generation returned invalid structure or no keys');
    }
    
    console.log('🔑 JWKS generated successfully:', {
      keyCount: jwks.keys.length,
      keyIds: jwks.keys.map(k => k.kid),
      keysOnDisk: keysOnDisk.length,
      keysInMemory: keysInMemory.length
    });
    
    // Set proper headers for JWKS endpoint
    // IMPORTANT: Reduced cache time for hosted-to-hosted scenarios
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
    
    res.json(jwks);
    
  } catch (error) {
    console.error('❌ Error generating JWKS:', error);
    console.error('❌ Error stack:', error.stack);
    
    // Set CORS headers even on error
    res.set({
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    
    res.status(500).json({ 
      error: 'Failed to generate JWKS',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
};

/**
 * Primary JWKS endpoint used by attendance portal and other SSO applications
 * Route: /api/auth/jwks
 */
router.get('/api/auth/jwks', handleJWKS);
router.options('/api/auth/jwks', (req, res) => {
  // Handle CORS preflight for JWKS endpoint
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400' // 24 hours
  });
  res.status(204).end();
});

/**
 * Standard OAuth2/OpenID Connect JWKS endpoint (for compatibility)
 * Route: /.well-known/jwks.json
 */
router.get('/.well-known/jwks.json', handleJWKS);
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

module.exports = router;
