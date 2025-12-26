const jwt = require('jsonwebtoken');
const jwtKeyManager = require('./jwtKeys');

/**
 * Unified Token Issuer
 * 
 * SINGLE SOURCE OF TRUTH for JWT token signing
 * Ensures all tokens are signed with the same key material that verification uses
 * 
 * SECURITY REQUIREMENTS:
 * - Uses RS256 algorithm only
 * - Uses active key from JWTKeyManager
 * - Sets correct kid in header
 * - Enforces iss, aud, exp, iat claims
 * - No fallback secrets
 * - No HS256 support
 */
class TokenIssuer {
  /**
   * Issue an access token
   * 
   * @param {Object} user - User object
   * @param {Object} options - Additional options
   * @param {string} options.audience - Token audience (default: 'sso-apps')
   * @param {string} options.expiresIn - Token expiration (default: '15m')
   * @param {Array} options.scopes - Token scopes (optional)
   * @param {string} options.clientId - OAuth client ID (optional, for OAuth tokens)
   * @returns {string} Signed JWT token
   */
  static issueAccessToken(user, options = {}) {
    const {
      audience = 'sso-apps',
      expiresIn = '15m',
      scopes = null,
      clientId = null
    } = options;

    // SECURITY: Get the active private key and key ID
    // This ensures we use the same key that verification will use
    let privateKey;
    let keyId;
    
    try {
      privateKey = jwtKeyManager.getPrivateKey(); // Gets active key
      keyId = jwtKeyManager.getKeyId(); // Gets active key ID
    } catch (error) {
      console.error('❌ CRITICAL: Failed to get signing key:', error.message);
      throw new Error('Token signing failed: No active signing key available');
    }

    // Log key ID for debugging
    console.log(`🔑 Issuing token with key ID: ${keyId}, audience: ${audience}`);

    // SECURITY: Build payload with ONLY identity data (per OIDC spec)
    // Protocol claims (iss, aud, exp, iat) MUST be in jwt.sign() options, NOT in payload
    // This prevents "Bad options.issuer" errors and follows Google/Auth0/Keycloak standards
    const payload = {
      sub: user._id.toString(),
      // DO NOT include iss, aud, exp, iat in payload - these go in jwt.sign() options
      // iat will be set automatically by jwt.sign()
      
      // User identity claims (OIDC standard)
      userId: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
      authMethod: 'SSO',
      
      // Additional user info
      employeeId: user.employeeId || user._id.toString(),
      department: user.department,
      position: user.position,
      
      // Nested user object for backward compatibility
      user: {
        id: user._id.toString(),
        employeeId: user.employeeId || user._id.toString(),
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department,
        position: user.position
      }
    };

    // Add OAuth-specific claims if provided
    if (clientId) {
      payload.client_id = clientId;
    }

    if (scopes && Array.isArray(scopes) && scopes.length > 0) {
      payload.scope = scopes.join(' ');
    }

    // SECURITY: Sign with RS256 only, explicit key ID in header
    // Protocol claims (iss, aud, exp, iat) are set via options, NOT in payload
    // This follows OIDC/OAuth 2.0 standards (Google, Auth0, Keycloak)
    // PHASE 4: Add jti (JWT ID) for token revocation and session tracking
    const crypto = require('crypto');
    const jti = crypto.randomBytes(16).toString('hex');
    
    const token = jwt.sign(payload, privateKey, {
      algorithm: 'RS256', // Only RS256, no HS256
      issuer: 'sso-portal', // Protocol claim in options (not payload)
      audience: audience, // Protocol claim in options (not payload)
      keyid: keyId, // CRITICAL: Set key ID in header
      expiresIn: expiresIn, // Protocol claim in options (not payload)
      jwtid: jti // PHASE 4: JWT ID for token revocation and session tracking
    });

    // Verify the token was signed correctly (sanity check)
    try {
      const decoded = jwt.decode(token, { complete: true });
      if (!decoded || !decoded.header || decoded.header.kid !== keyId) {
        console.error('❌ CRITICAL: Token header does not match signing key ID!');
        console.error(`Expected kid: ${keyId}, Got: ${decoded?.header?.kid}`);
        throw new Error('Token signing verification failed: Key ID mismatch');
      }
      if (decoded.header.alg !== 'RS256') {
        console.error('❌ CRITICAL: Token algorithm is not RS256!');
        throw new Error('Token signing verification failed: Algorithm mismatch');
      }
    } catch (verifyError) {
      console.error('❌ CRITICAL: Failed to verify signed token:', verifyError.message);
      throw new Error('Token signing verification failed');
    }

    console.log(`✅ Token issued successfully for ${user.email} with key ${keyId}`);
    return token;
  }

  /**
   * Issue an OAuth 2.0 / OIDC access token
   * 
   * @param {Object} user - User object
   * @param {string} clientId - OAuth client ID (becomes audience)
   * @param {Array} scopes - Requested scopes
   * @param {string} expiresIn - Token expiration (default: '1h')
   * @returns {string} Signed JWT token
   */
  static issueOAuthAccessToken(user, clientId, scopes = [], expiresIn = '1h') {
    return this.issueAccessToken(user, {
      audience: clientId, // OAuth tokens use client_id as audience
      expiresIn: expiresIn,
      scopes: scopes,
      clientId: clientId
    });
  }

  /**
   * Issue an OIDC ID token
   * 
   * @param {Object} user - User object
   * @param {string} clientId - OAuth client ID (becomes audience)
   * @param {string} nonce - OIDC nonce (optional)
   * @param {Array} scopes - Requested scopes
   * @returns {string} Signed JWT ID token
   */
  static issueIdToken(user, clientId, nonce = null, scopes = []) {
    const privateKey = jwtKeyManager.getPrivateKey();
    const keyId = jwtKeyManager.getKeyId();

    // SECURITY: Build payload with ONLY identity data (per OIDC spec)
    // Protocol claims (iss, aud, exp, iat) MUST be in jwt.sign() options, NOT in payload
    const payload = {
      sub: user._id.toString(),
      // DO NOT include iss, aud, exp, iat in payload - these go in jwt.sign() options
      auth_time: Math.floor(Date.now() / 1000),
      nonce: nonce || undefined,
      // Standard OIDC identity claims
      email: user.email,
      email_verified: true,
      name: user.name,
      preferred_username: user.email
    };

    // Add profile claims if requested
    if (scopes.includes('profile')) {
      const nameParts = user.name.split(' ');
      payload.given_name = nameParts[0];
      payload.family_name = nameParts.slice(1).join(' ') || '';
      payload.updated_at = Math.floor(user.updatedAt.getTime() / 1000);
    }

    // SECURITY: Protocol claims in options, not payload (OIDC standard)
    const idToken = jwt.sign(payload, privateKey, {
      algorithm: 'RS256',
      issuer: 'sso-portal', // Protocol claim in options
      audience: clientId, // Protocol claim in options
      keyid: keyId,
      expiresIn: '1h' // Protocol claim in options
    });

    console.log(`✅ ID token issued for client ${clientId} with key ${keyId}`);
    return idToken;
  }
}

module.exports = TokenIssuer;

