const OAuthClient = require('../models/OAuthClient');
const AuthorizationCode = require('../models/AuthorizationCode');
const User = require('../models/User');
const jwt = require('jsonwebtoken');
const jwtKeyManager = require('../utils/jwtKeys');
const TokenIssuer = require('../utils/tokenIssuer');
const crypto = require('crypto');
const { generateDeviceFingerprint } = require('../middleware/conditionalAccess');

/**
 * GET /oauth/authorize
 * OAuth 2.0 Authorization Endpoint
 * 
 * Implements Authorization Code Flow with PKCE support
 */
exports.authorize = async (req, res) => {
  try {
    // Extract OAuth 2.0 parameters
    const {
      client_id,
      redirect_uri,
      response_type,
      scope,
      state,
      nonce,
      code_challenge,
      code_challenge_method
    } = req.query;
    
    // Validate required parameters
    if (!client_id) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'client_id is required'
      });
    }
    
    if (!redirect_uri) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'redirect_uri is required'
      });
    }
    
    if (!response_type) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'response_type is required'
      });
    }
    
    // Validate response_type
    const validResponseTypes = ['code'];
    if (!validResponseTypes.includes(response_type)) {
      return res.status(400).json({
        error: 'unsupported_response_type',
        error_description: `response_type must be one of: ${validResponseTypes.join(', ')}`
      });
    }
    
    // Find client
    const client = await OAuthClient.findOne({ 
      clientId: client_id, 
      isActive: true 
    });
    
    if (!client) {
      return res.status(400).json({
        error: 'invalid_client',
        error_description: 'Client not found or inactive'
      });
    }
    
    // Validate redirect URI
    if (!client.validateRedirectUri(redirect_uri)) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'redirect_uri does not match registered URIs'
      });
    }
    
    // Validate scopes
    const requestedScopes = scope ? scope.split(' ') : [];
    const scopeValidation = client.validateScope(requestedScopes);
    if (!scopeValidation.valid) {
      return res.status(400).json({
        error: 'invalid_scope',
        error_description: `Invalid scopes: ${scopeValidation.invalid.join(', ')}`
      });
    }
    
    // SECURITY: PKCE validation (mandatory for public clients)
    if (client.clientType === 'public' || client.pkceRequired) {
      if (!code_challenge) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: 'code_challenge is required for public clients (PKCE is mandatory)'
        });
      }
      
      if (!code_challenge_method || !['S256', 'plain'].includes(code_challenge_method)) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: 'code_challenge_method must be S256 (recommended) or plain'
        });
      }
      
      // SECURITY: Prefer S256 over plain (more secure)
      if (code_challenge_method === 'plain') {
        console.warn(`⚠️ Client ${client_id} using plain code_challenge_method - S256 is recommended`);
      }
    }
    
    // SECURITY: Validate state parameter (CSRF protection)
    // State is optional but recommended - we'll include it in the code for validation on token exchange
    if (!state) {
      console.warn(`⚠️ OAuth authorization request without state parameter (CSRF protection recommended)`);
    }
    
    // SECURITY: Validate nonce for OIDC (required if openid scope is requested)
    // Reuse requestedScopes from line 81 - single source of truth for scope parsing
    if (requestedScopes.includes('openid') && !nonce) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'nonce is required when requesting openid scope (OpenID Connect)'
      });
    }
    
    // SECURITY: Check if user is authenticated
    // The protect middleware should handle this, but double-check
    if (!req.user || !req.user.id) {
      // User not authenticated - redirect to login with return URL
      // Preserve OAuth parameters for after login
      const loginUrl = new URL('/login', `${req.protocol}://${req.get('host')}`);
      const returnUrl = new URL(req.originalUrl, `${req.protocol}://${req.get('host')}`);
      loginUrl.searchParams.set('return_url', returnUrl.toString());
      return res.redirect(loginUrl.toString());
    }
    
    const user = await User.findById(req.user.id);
    if (!user || !user.isActive) {
      return res.status(401).json({
        error: 'access_denied',
        error_description: 'User not found or inactive'
      });
    }
    
    // Create authorization code
    const authCode = await AuthorizationCode.createCode({
      codeChallenge: code_challenge,
      codeChallengeMethod: code_challenge_method,
      clientId: client_id,
      user: user._id,
      redirectUri: redirect_uri,
      scopes: scopeValidation.scopes,
      nonce: nonce,
      state: state,
      ipAddress: req.ip || req.connection.remoteAddress
    });
    
    // Build redirect URL with authorization code
    const redirectUrl = new URL(redirect_uri);
    redirectUrl.searchParams.set('code', authCode.code);
    if (state) {
      redirectUrl.searchParams.set('state', state);
    }
    
    console.log(`✅ Authorization code issued for client ${client_id}, user ${user.email}`);
    
    // Redirect to client with authorization code
    res.redirect(redirectUrl.toString());
    
  } catch (error) {
    console.error('Error in authorization endpoint:', error);
    res.status(500).json({
      error: 'server_error',
      error_description: 'An error occurred during authorization'
    });
  }
};

/**
 * POST /oauth/token
 * OAuth 2.0 Token Endpoint
 * 
 * Supports:
 * - Authorization Code Flow (authorization_code)
 * - Client Credentials Flow (client_credentials) - Phase 6
 */
exports.token = async (req, res) => {
  try {
    const {
      grant_type,
      code,
      redirect_uri,
      client_id,
      client_secret,
      code_verifier,
      scope
    } = req.body;
    
    // PHASE 6: Support Client Credentials Flow for service-to-service auth
    if (grant_type === 'client_credentials') {
      return await this.handleClientCredentials(req, res, client_id, client_secret, scope);
    }
    
    // Authorization Code Flow
    if (grant_type !== 'authorization_code') {
      return res.status(400).json({
        error: 'unsupported_grant_type',
        error_description: `grant_type must be 'authorization_code' or 'client_credentials'`
      });
    }
    
    // Validate required parameters
    if (!code) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'code is required'
      });
    }
    
    if (!redirect_uri) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'redirect_uri is required'
      });
    }
    
    if (!client_id) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'client_id is required'
      });
    }
    
    // Find authorization code
    const authCode = await AuthorizationCode.findOne({
      code,
      used: false
    }).populate('user');
    
    if (!authCode) {
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'Authorization code not found or already used'
      });
    }
    
    // Check expiration
    if (authCode.expiresAt < new Date()) {
      await authCode.markAsUsed();
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'Authorization code has expired'
      });
    }
    
    // Find client
    const client = await OAuthClient.findOne({
      clientId: client_id,
      isActive: true
    });
    
    if (!client) {
      return res.status(400).json({
        error: 'invalid_client',
        error_description: 'Client not found or inactive'
      });
    }
    
    // Verify client_id matches
    if (authCode.clientId !== client_id) {
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'Client ID mismatch'
      });
    }
    
    // Verify redirect_uri matches
    if (authCode.redirectUri !== redirect_uri) {
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'redirect_uri mismatch'
      });
    }
    
    // Verify client secret (for confidential clients)
    if (client.clientType === 'confidential') {
      if (!client_secret) {
        return res.status(401).json({
          error: 'invalid_client',
          error_description: 'client_secret is required for confidential clients'
        });
      }
      
      const secretValid = await client.verifySecret(client_secret);
      if (!secretValid) {
        return res.status(401).json({
          error: 'invalid_client',
          error_description: 'Invalid client_secret'
        });
      }
    }
    
    // Verify PKCE code challenge (if required)
    if (authCode.codeChallenge) {
      if (!code_verifier) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: 'code_verifier is required (PKCE)'
        });
      }
      
      const challengeValid = authCode.verifyCodeChallenge(code_verifier);
      if (!challengeValid) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'Invalid code_verifier'
        });
      }
    }
    
    // Mark code as used (single-use)
    await authCode.markAsUsed();
    
    const user = authCode.user;
    if (!user || !user.isActive) {
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'User not found or inactive'
      });
    }
    
    // SECURITY: Generate access token using unified token issuer
    const accessToken = TokenIssuer.issueOAuthAccessToken(
      user,
      client_id,
      authCode.scopes,
      '1h'
    );
    
    // SECURITY: Generate id_token using unified token issuer (if OIDC is supported and requested)
    let idToken = null;
    if (client.supportsOIDC && authCode.scopes.includes('openid')) {
      // SECURITY: Validate nonce if provided (required for OIDC)
      if (authCode.nonce && !authCode.nonce.trim()) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: 'nonce is required for OpenID Connect'
        });
      }
      
      idToken = TokenIssuer.issueIdToken(
        user,
        client_id,
        authCode.nonce,
        authCode.scopes
      );
    }
    
    // Generate refresh token (optional, for future implementation)
    // For now, clients must re-authorize when access token expires
    
    console.log(`✅ Token issued for client ${client_id}, user ${user.email}`);
    
    // Return token response
    const tokenResponse = {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: authCode.scopes.join(' ')
    };
    
    if (idToken) {
      tokenResponse.id_token = idToken;
    }
    
    res.json(tokenResponse);
    
  } catch (error) {
    console.error('Error in token endpoint:', error);
    res.status(500).json({
      error: 'server_error',
      error_description: 'An error occurred during token exchange'
    });
  }
};

/**
 * GET /.well-known/openid-configuration
 * OpenID Connect Discovery Endpoint
 */
exports.openidConfiguration = async (req, res) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  
  // Set CORS headers for discovery endpoint (required for OIDC)
  res.set({
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Cache-Control': 'public, max-age=3600' // Cache for 1 hour
  });
  
  const config = {
    issuer: 'sso-portal',
    authorization_endpoint: `${baseUrl}/oauth/authorize`,
    token_endpoint: `${baseUrl}/oauth/token`,
    userinfo_endpoint: `${baseUrl}/api/auth/userinfo`,
    jwks_uri: `${baseUrl}/.well-known/jwks.json`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'client_credentials'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'profile', 'email'],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
    claims_supported: [
      'sub',
      'iss',
      'aud',
      'exp',
      'iat',
      'auth_time',
      'nonce',
      'email',
      'email_verified',
      'name',
      'preferred_username'
    ],
    code_challenge_methods_supported: ['S256', 'plain']
  };
  
  console.log(`✅ OIDC discovery configuration served for ${baseUrl}`);
  res.json(config);
};

/**
 * Handle OAuth 2.0 Client Credentials Flow
 * PHASE 6: Service-to-service authentication
 */
exports.handleClientCredentials = async (req, res, client_id, client_secret, scope) => {
  try {
    // Validate required parameters
    if (!client_id) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'client_id is required'
      });
    }
    
    if (!client_secret) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'client_secret is required for client_credentials flow'
      });
    }
    
    // Find OAuth client
    const client = await OAuthClient.findOne({
      clientId: client_id,
      isActive: true
    });
    
    if (!client) {
      return res.status(401).json({
        error: 'invalid_client',
        error_description: 'Client not found or inactive'
      });
    }
    
    // Verify client supports client_credentials grant
    if (!client.grantTypes.includes('client_credentials')) {
      return res.status(400).json({
        error: 'unauthorized_client',
        error_description: 'Client does not support client_credentials grant type'
      });
    }
    
    // Verify client secret
    const secretValid = await client.verifySecret(client_secret);
    if (!secretValid) {
      return res.status(401).json({
        error: 'invalid_client',
        error_description: 'Invalid client_secret'
      });
    }
    
    // PHASE 6: Check if this is a service account and validate IP
    const ServiceAccount = require('../models/ServiceAccount');
    const serviceAccount = await ServiceAccount.findOne({
      oauthClient: client._id,
      isActive: true
    }).populate('oauthClient');
    
    if (serviceAccount) {
      // Validate IP address (conditional access)
      const clientIP = req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for']?.split(',')[0]?.trim();
      const ipValidation = serviceAccount.validateIP(clientIP);
      
      if (!ipValidation.allowed) {
        console.warn(`⚠️ Service account ${serviceAccount.accountId} access denied from IP ${clientIP}: ${ipValidation.reason}`);
        return res.status(403).json({
          error: 'access_denied',
          error_description: `IP address validation failed: ${ipValidation.reason}`
        });
      }
      
      // Record usage
      await serviceAccount.recordUsage(clientIP);
    }
    
    // Validate requested scopes
    const requestedScopes = scope ? scope.split(' ') : [];
    const scopeValidation = client.validateScope(requestedScopes);
    if (!scopeValidation.valid) {
      return res.status(400).json({
        error: 'invalid_scope',
        error_description: `Invalid scopes: ${scopeValidation.invalid.join(', ')}`
      });
    }
    
    // Generate access token for service account
    // Note: Service accounts don't have a user, so we use client_id as sub
    const privateKey = jwtKeyManager.getPrivateKey();
    const keyId = jwtKeyManager.getKeyId();
    
    const accessTokenPayload = {
      sub: client_id, // For service accounts, sub is the client_id
      iss: 'sso-portal',
      aud: client_id,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + (60 * 60), // 1 hour
      scope: scopeValidation.scopes.join(' '),
      client_id: client_id,
      grant_type: 'client_credentials'
    };
    
    const accessToken = jwt.sign(accessTokenPayload, privateKey, {
      algorithm: 'RS256',
      audience: client_id,
      keyid: keyId,
      expiresIn: '1h',
      jwtid: crypto.randomBytes(16).toString('hex') // jti for token revocation
    });
    
    console.log(`✅ Client credentials token issued for client ${client_id}`);
    
    // Return token response (no refresh token for client credentials)
    res.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: scopeValidation.scopes.join(' ')
    });
    
  } catch (error) {
    console.error('Error in client credentials flow:', error);
    res.status(500).json({
      error: 'server_error',
      error_description: 'An error occurred during token issuance'
    });
  }
};

