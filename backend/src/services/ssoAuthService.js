const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const App = require('../models/App');
const AppCredential = require('../models/AppCredential');
const jwtKeyManager = require('../utils/jwtKeys');

const normalizeEmail = (email) => {
  if (!email || typeof email !== 'string') {
    return null;
  }
  return email.trim().toLowerCase();
};

class SSOAuthService {
  constructor() {
    this.jwtExpiry = process.env.JWT_EXPIRY || '15m';
    this.refreshTokenExpiry = process.env.REFRESH_TOKEN_EXPIRY || '7d';
  }

  // Generate JWT token for SSO authentication using RS256
  // Now includes app-specific credentials from AppCredential
  async generateSSOToken(user, app, options = {}) {
    try {
      // Always get the current active key for signing (ensures fresh tokens use current key)
      const privateKey = jwtKeyManager.getPrivateKey();
      const keyId = jwtKeyManager.getKeyId();
      
      console.log(`[SSOAuthService] Generating new SSO token with key: ${keyId}`);
      console.log(`[SSOAuthService] Key ID will be embedded in token header for validation`);
      
      // Retrieve app-specific credentials for this user
      let appEmail = null;
      let appPassword = null;
      let appCredentialAdditionalData = null;
      
      try {
        const mongoose = require('mongoose');
        const userId = user._id || user.id;
        const appId = app._id || app.id;
        
        // Ensure ObjectId format for query
        const userObjectId = mongoose.Types.ObjectId.isValid(userId) 
          ? (userId instanceof mongoose.Types.ObjectId ? userId : new mongoose.Types.ObjectId(userId))
          : userId;
        const appObjectId = mongoose.Types.ObjectId.isValid(appId)
          ? (appId instanceof mongoose.Types.ObjectId ? appId : new mongoose.Types.ObjectId(appId))
          : appId;
        
        console.log(`[SSOAuthService] Querying AppCredential for user: ${userObjectId}, app: ${appObjectId}`);
        
        const appCredential = await AppCredential.findOne({
          user: userObjectId,
          app: appObjectId,
          isActive: true
        });
        
        if (appCredential) {
          // Decrypt app-specific credentials
          try {
            appEmail = appCredential.getDecryptedUsername();
            appPassword = appCredential.getDecryptedPassword();
            console.log(`✅ [SSOAuthService] Retrieved app credentials for ${app.name}: ${appEmail}`);
            console.log(`✅ [SSOAuthService] Password retrieved: ${appPassword ? 'YES' : 'NO'}`);
            try {
              if (typeof appCredential.getDecryptedAdditionalData === 'function') {
                appCredentialAdditionalData = appCredential.getDecryptedAdditionalData();
                if (appCredentialAdditionalData) {
                  console.log(`✅ [SSOAuthService] Credential additional data: ${JSON.stringify(appCredentialAdditionalData)}`);
                }
              }
            } catch (additionalDataError) {
              console.warn(`⚠️ [SSOAuthService] Failed to decrypt credential additional data: ${additionalDataError.message}`);
            }
          } catch (decryptError) {
            console.error(`❌ [SSOAuthService] Error decrypting credentials: ${decryptError.message}`);
            throw decryptError;
          }
        } else {
          console.warn(`⚠️ [SSOAuthService] No app credentials found for user ${user.email} (${userObjectId}) and app ${app.name} (${appObjectId})`);
          console.warn(`⚠️ [SSOAuthService] Query was: { user: ${userObjectId}, app: ${appObjectId}, isActive: true }`);
          console.warn(`⚠️ [SSOAuthService] Falling back to SSO email: ${user.email}`);
          // Fallback to SSO email if no credentials stored
          appEmail = user.email;
          appPassword = null; // No password available
        }
      } catch (error) {
        console.error(`❌ [SSOAuthService] Error retrieving app credentials: ${error.message}`);
        console.error(`❌ [SSOAuthService] Error stack:`, error.stack);
        // Fallback to SSO email on error
        appEmail = user.email;
        appPassword = null;
      }
      
      const effectiveEmail = appEmail || user.email;
      const originalSsoEmail = user.email;
      const normalizedAppEmail = normalizeEmail(appEmail);
      const normalizedSsoEmail = normalizeEmail(originalSsoEmail);

      const mapRoleToCanonical = (role) => {
        if (!role || (typeof role === 'string' && role.trim() === '')) {
          return 'employee';
        }
        const normalized = role.toString().toLowerCase().trim();
        if (['admin', 'administrator', 'system'].includes(normalized)) return 'admin';
        if (['hr', 'human resources'].includes(normalized)) return 'hr';
        if (['intern', 'internship', 'trainee'].includes(normalized)) return 'intern';
        if (['employee', 'emp', 'staff'].includes(normalized)) return 'employee';
        return normalized;
      };

      const extractRoleFromAdditionalData = (data) => {
        if (!data || typeof data !== 'object') {
          return null;
        }

        const preferredKeys = ['role', 'appRole', 'userRole', 'accountRole', 'accountType'];
        for (const key of preferredKeys) {
          const value = data[key];
          if (typeof value === 'string' && value.trim()) {
            return value;
          }
        }
        return null;
      };

      const additionalDataRole = extractRoleFromAdditionalData(appCredentialAdditionalData);
      const emailsDiffer = normalizedAppEmail && normalizedSsoEmail
        ? normalizedAppEmail !== normalizedSsoEmail
        : false;

      let resolvedRole;
      let roleSource;
      if (additionalDataRole) {
        resolvedRole = mapRoleToCanonical(additionalDataRole);
        roleSource = 'app-credential';
      } else if (emailsDiffer) {
        resolvedRole = mapRoleToCanonical('employee');
        roleSource = 'credential-email-fallback';
      } else {
        resolvedRole = mapRoleToCanonical(user.role);
        roleSource = 'sso-user';
      }
      const hasAdminRoleFlag = typeof user.role === 'string' && user.role.toLowerCase() === 'admin';
      const hasAdminEmailFlag = typeof user.email === 'string' && user.email.endsWith('@bylineadmin.com');
      if ((hasAdminRoleFlag || hasAdminEmailFlag) && resolvedRole !== 'admin') {
        resolvedRole = 'admin';
        roleSource = hasAdminRoleFlag ? 'sso-user-forced-admin' : 'email-forced-admin';
      }
      // CRITICAL SECURITY FIX: Passwords are NEVER included in tokens
      // Use secure server-side sessions for auto-login instead
      
      // Create secure session for auto-login (if credentials exist)
      let sessionId = null;
      if (appEmail && appPassword) {
        const Session = require('../models/Session');
        const deviceInfo = options.deviceInfo || {};
        
        try {
          const session = await Session.createSession(
            user,
            app,
            {
              username: appEmail,
              password: appPassword,
              additionalData: appCredentialAdditionalData
            },
            deviceInfo,
            5 // 5 minute TTL for auto-login sessions
          );
          sessionId = session.sessionId;
          console.log(`[SSOAuthService] ✅ Secure session created for auto-login: ${sessionId.substring(0, 8)}...`);
        } catch (sessionError) {
          console.error(`[SSOAuthService] ❌ Failed to create secure session: ${sessionError.message}`);
          // Continue without session - app will need to handle login manually
        }
      }
      
      const payload = {
        sub: user._id ? user._id.toString() : user.id,
        iss: 'sso-portal',
        // Note: aud is set via audience option in jwt.sign() - don't set it here
        iat: Math.floor(Date.now() / 1000),
        // Note: exp is automatically calculated by jwt.sign() from expiresIn option
        
        // App-specific email (for identification, NOT for authentication)
        appEmail: appEmail,
        appName: app.name,
        
        // Secure session ID for auto-login (if available)
        // Apps should exchange this sessionId for credentials via /api/auth/session/:sessionId
        sessionId: sessionId, // Only present if credentials exist
        
        // User information (SSO user info - kept for reference/backward compatibility)
        userId: user._id ? user._id.toString() : user.id,
        email: effectiveEmail, // Use app-specific email for downstream systems
        ssoEmail: originalSsoEmail,
        name: user.name,
        employeeId: user.employeeId || (user._id ? user._id.toString() : user.id),
        department: user.department,
        position: user.position,
        role: resolvedRole, // Include resolved role
        authMethod: 'SSO',
        
        // App information
        appId: app._id ? app._id.toString() : app.id,
        
        // Additional options (but NEVER passwords)
        ...options
      };
      
      // SECURITY VALIDATION: Fail if password is accidentally added
      if (payload.appPassword || payload.password || payload.encryptedPassword) {
        throw new Error('SECURITY VIOLATION: Passwords cannot be included in token payloads!');
      }

      // Sign token with explicit audience 'sso-apps'
      // IMPORTANT: Always use fixed 'sso-apps' audience, never use appId or dynamic values
      const token = jwt.sign(payload, privateKey, {
        algorithm: 'RS256',
        audience: 'sso-apps', // Fixed value - do not use appId or appConfig.audience
        keyid: keyId,
        expiresIn: '15m' // 15 minutes - jwt.sign() will automatically calculate exp from this
      });

      // Decode token to verify audience and key ID were set correctly
      const decodedToken = jwt.decode(token);
      const tokenKeyId = decodedToken ? (decodedToken.header || {}).kid : null;
      
      console.log(`[SSOAuthService] ✅ Fresh SSO token generated for ${effectiveEmail} (SSO ${originalSsoEmail})`);
      console.log(`[SSOAuthService] Token details: keyId=${tokenKeyId || keyId}, audience=${decodedToken.aud}, expiresIn=15m`);
      console.log(`[SSOAuthService] Role resolved as ${resolvedRole} (${roleSource}) and embedded in token payload.`);
      console.log(`[SSOAuthService] Token includes appEmail: ${!!decodedToken.appEmail}, sessionId: ${!!decodedToken.sessionId}`);
      
      // SECURITY VALIDATION: Verify no passwords in token
      if (decodedToken.appPassword || decodedToken.password) {
        throw new Error('SECURITY VIOLATION: Password detected in token after signing! This should never happen.');
      }
      
      // Verify the key used for signing is the current active key
      const currentActiveKeyId = jwtKeyManager.getKeyId();
      if (tokenKeyId !== currentActiveKeyId && keyId !== currentActiveKeyId) {
        console.warn(`⚠️ [SSOAuthService] WARNING: Token key ID (${tokenKeyId || keyId}) doesn't match current active key (${currentActiveKeyId})`);
      } else {
        console.log(`[SSOAuthService] ✅ Token signed with current active key: ${currentActiveKeyId}`);
      }
      
      if (additionalDataRole) {
        console.log(`[SSOAuthService] Role supplied via credential additional data: ${additionalDataRole}`);
      }
      if (!decodedToken.sessionId && appEmail && appPassword) {
        console.warn(`⚠️ [SSOAuthService] WARNING: Session creation failed - auto-login may not work!`);
      }
      
      return token;
    } catch (error) {
      console.error('❌ Error generating SSO token:', error);
      throw new Error('Failed to generate SSO token');
    }
  }

  // Generate refresh token using RS256
  generateRefreshToken(user) {
    try {
      const privateKey = jwtKeyManager.getPrivateKey();
      const keyId = jwtKeyManager.getKeyId();
      
      const payload = {
        sub: user._id ? user._id.toString() : user.id,
        iss: 'sso-portal',
        aud: 'sso-portal',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + (7 * 24 * 60 * 60), // 7 days
        type: 'refresh',
        employeeId: user.employeeId || (user._id ? user._id.toString() : user.id)
      };

      const token = jwt.sign(payload, privateKey, {
        algorithm: 'RS256',
        keyid: keyId
      });

      return token;
    } catch (error) {
      console.error('❌ Error generating refresh token:', error);
      throw new Error('Failed to generate refresh token');
    }
  }

  // Verify SSO token using RS256
  verifySSOToken(token) {
    try {
      // Decode header to get key ID
      let decodedHeader;
      try {
        decodedHeader = jwt.decode(token, { complete: true });
        if (!decodedHeader || !decodedHeader.header.kid) {
          throw new Error('Token missing key ID');
        }
      } catch (error) {
        return {
          valid: false,
          error: 'Invalid token format'
        };
      }

      // Try to validate with the specific key ID first
      let decoded;
      try {
        const publicKey = jwtKeyManager.getPublicKey(decodedHeader.header.kid);
        decoded = jwt.verify(token, publicKey, {
          algorithms: ['RS256'],
          issuer: 'sso-portal',
          audience: (aud) => {
            return aud === 'sso-apps' || typeof aud === 'string';
          }
        });
      } catch (error) {
        // Try all available keys
        const availableKeyIds = jwtKeyManager.getAvailableKeyIds();
        
        for (const keyId of availableKeyIds) {
          try {
            const publicKey = jwtKeyManager.getPublicKey(keyId);
            decoded = jwt.verify(token, publicKey, { 
              algorithms: ['RS256'],
              issuer: 'sso-portal',
              audience: (aud) => {
                return aud === 'sso-apps' || typeof aud === 'string';
              }
            });
            break;
          } catch (err) {
            continue;
          }
        }
        
        if (!decoded) {
          return {
            valid: false,
            error: 'Invalid token signature'
          };
        }
      }

      // Check if token is expired
      if (decoded.exp && decoded.exp < Date.now() / 1000) {
        return {
          valid: false,
          error: 'Token expired'
        };
      }

      return {
        valid: true,
        user: {
          id: decoded.sub,
          email: decoded.email,
          name: decoded.name,
          role: decoded.role || null,
          employeeId: decoded.employeeId
        },
        app: {
          id: decoded.appId,
          name: decoded.appName
        },
        payload: decoded
      };
    } catch (error) {
      console.error('❌ SSO token verification failed:', error.message);
      return {
        valid: false,
        error: error.message
      };
    }
  }

  // Create SSO login URL for application
  async createSSOLoginURL(app, user, returnUrl = null) {
    try {
      const ssoToken = await this.generateSSOToken(user, app);
      
      // Use SSO callback URL if configured, otherwise use app URL
      let targetUrl = app.ssoCallbackUrl || app.ssoRedirectUrl || app.appUrl;
      
      // If ssoCallbackUrl is relative, make it absolute
      if (targetUrl && !targetUrl.startsWith('http')) {
        const baseUrl = new URL(app.appUrl);
        targetUrl = new URL(targetUrl, baseUrl.origin).toString();
      }
      
      const url = new URL(targetUrl);
      
      // Add SSO token to query parameters
      // External apps should check for 'token' or 'sso_token' parameter
      // Some apps might expect 'sso_token' specifically (like attendance portal)
      url.searchParams.set('sso_token', ssoToken);  // Primary parameter for attendance portal
      url.searchParams.set('token', ssoToken);       // Alternative name for compatibility
      
      if (returnUrl) {
        url.searchParams.set('return_url', returnUrl);
      } else if (app.ssoRedirectUrl) {
        url.searchParams.set('return_url', app.ssoRedirectUrl);
      } else {
        url.searchParams.set('return_url', app.appUrl);
      }

      const ssoUrl = url.toString();
      
      console.log(`🔗 Created SSO login URL for ${app.name}`);
      console.log(`   Using callback URL: ${app.ssoCallbackUrl || 'default (appUrl)'}`);
      console.log(`   URL: ${ssoUrl.substring(0, 150)}...`);
      console.log(`   Token length: ${ssoToken.length} characters`);
      console.log(`   JWKS endpoint: https://sso.bylinelms.com/.well-known/jwks.json`);
      
      return ssoUrl;
    } catch (error) {
      console.error('❌ Error creating SSO login URL:', error);
      throw new Error('Failed to create SSO login URL');
    }
  }

  // Perform SSO authentication for application
  async performSSOAuthentication(appId, userId, options = {}) {
    try {
      console.log(`🚀 Starting SSO authentication for user ${userId} to app ${appId}`);

      const [user, app] = await Promise.all([
        User.findById(userId),
        App.findById(appId)
      ]);

      if (!user) throw new Error('User not found');
      if (!app) throw new Error('Application not found');
      if (!app.isActive) throw new Error('Application is not active');

      // Generate SSO token (now async and includes app credentials)
      const ssoToken = await this.generateSSOToken(user, app, options);
      
      // Create authenticated URL (now async)
      const authenticatedUrl = await this.createSSOLoginURL(app, user, options.returnUrl);

      console.log(`✅ SSO authentication prepared for ${user.name} to ${app.name}`);

      return {
        success: true,
        ssoToken: ssoToken,
        authenticatedUrl: authenticatedUrl,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role
        },
        app: {
          id: app.id,
          name: app.name,
          url: app.appUrl
        },
        expiresAt: new Date(Date.now() + 15 * 60 * 1000), // 15 minutes
        message: 'SSO authentication successful'
      };

    } catch (error) {
      console.error(`❌ SSO authentication failed:`, error.message);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Validate SSO callback from application
  async validateSSOCallback(token, appId) {
    try {
      console.log(`🔍 Validating SSO callback for app ${appId}`);

      // Verify the token
      const verification = this.verifySSOToken(token);
      if (!verification.valid) {
        return {
          success: false,
          error: verification.error
        };
      }

      // Verify the app matches
      if (verification.app.id !== appId) {
        return {
          success: false,
          error: 'Token app mismatch'
        };
      }

      // Check if user still exists and is active
      const user = await User.findById(verification.user.id);
      if (!user || !user.isActive) {
        return {
          success: false,
          error: 'User not found or inactive'
        };
      }

      console.log(`✅ SSO callback validated for user ${user.name}`);

      return {
        success: true,
        user: verification.user,
        app: verification.app,
        token: token
      };

    } catch (error) {
      console.error('❌ SSO callback validation failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Create application-specific SSO integration
  generateAppIntegration(app) {
    const ssoPortalUrl = process.env.SSO_PORTAL_URL || 'http://localhost:3002';
    const integrationCode = `
// SSO Integration for ${app.name}
// Add this code to your application's authentication system

const axios = require('axios');
const jwt = require('jsonwebtoken');
const jwksClient = require('jwks-rsa');

// SSO Configuration
const SSO_CONFIG = {
  portalUrl: '${ssoPortalUrl}',
  issuer: 'sso-portal',
  audience: 'sso-apps',
  jwksUri: '${ssoPortalUrl}/.well-known/jwks.json'
};

// Initialize JWKS client for RS256 token verification
const client = jwksClient({
  jwksUri: SSO_CONFIG.jwksUri,
  cache: true,
  cacheMaxAge: 86400000 // 24 hours
});

// Get signing key from JWKS
function getKey(header, callback) {
  client.getSigningKey(header.kid, (err, key) => {
    const signingKey = key?.publicKey || key?.rsaPublicKey;
    callback(null, signingKey);
  });
}

// Middleware to handle SSO authentication
function ssoAuth(req, res, next) {
  try {
    // Get token from query parameters or Authorization header
    const token = req.query.token || req.query.sso_token || req.headers.authorization?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json({ 
        message: 'SSO token required',
        ssoLoginUrl: '${ssoPortalUrl}/login'
      });
    }

    // Verify the SSO token using JWKS
    jwt.verify(token, getKey, {
      issuer: SSO_CONFIG.issuer,
      audience: SSO_CONFIG.audience,
      algorithms: ['RS256']
    }, (err, decoded) => {
      if (err) {
        console.error('SSO authentication failed:', err);
        return res.status(401).json({ 
          message: 'Invalid SSO token',
          error: err.message,
          ssoLoginUrl: '${ssoPortalUrl}/login'
        });
      }

      // Attach user info to request
      req.ssoUser = {
        id: decoded.sub,
        userId: decoded.userId || decoded.sub,
        email: decoded.email,
        name: decoded.name,
        role: decoded.role,
        employeeId: decoded.employeeId || decoded.sub,
        department: decoded.department,
        position: decoded.position
      };

      next();
    });
  } catch (error) {
    console.error('SSO authentication error:', error);
    return res.status(401).json({ 
      message: 'SSO authentication failed',
      ssoLoginUrl: '${ssoPortalUrl}/login'
    });
  }
}

// Alternative: Verify token using backend API (simpler but requires network call)
async function verifyTokenWithAPI(token) {
  try {
    const response = await axios.post(\`\${SSO_CONFIG.portalUrl}/api/auth/verify\`, {
      token: token
    }, {
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    return response.data.valid ? response.data : null;
  } catch (error) {
    console.error('Token verification failed:', error);
    return null;
  }
}

// SSO Login endpoint with auto-login (using query parameter)
app.get('/', async (req, res) => {
  try {
    // Get token from query parameters
    const token = req.query.token || req.query.sso_token;
    
    if (!token) {
      return res.status(401).json({ 
        message: 'SSO token required',
        ssoLoginUrl: '${ssoPortalUrl}/login'
      });
    }

    // Verify the SSO token using JWKS
    jwt.verify(token, getKey, {
      issuer: SSO_CONFIG.issuer,
      audience: SSO_CONFIG.audience,
      algorithms: ['RS256']
    }, async (err, decoded) => {
      if (err) {
        console.error('SSO authentication failed:', err);
        return res.status(401).json({ 
          message: 'Invalid SSO token',
          error: err.message,
          ssoLoginUrl: '${ssoPortalUrl}/login'
        });
      }

      // Extract credentials from token for auto-login
      const appEmail = decoded.appEmail || decoded.email;
      const appPassword = decoded.appPassword;
      
      console.log('SSO token validated, attempting auto-login for:', appEmail);
      
      // Perform auto-login using credentials from token
      if (appEmail && appPassword) {
        try {
          // TODO: Replace with your actual login endpoint
          // This is a placeholder - you need to implement your app's login logic
          const loginResponse = await axios.post('YOUR_LOGIN_ENDPOINT', {
            email: appEmail,
            password: appPassword
          });
          
          // Set session/cookies from login response
          if (loginResponse.data.sessionToken) {
            res.cookie('sessionToken', loginResponse.data.sessionToken, {
              httpOnly: true,
              secure: process.env.NODE_ENV === 'production',
              sameSite: 'lax',
              maxAge: 24 * 60 * 60 * 1000 // 24 hours
            });
          }
          
          // Create session
          req.session.userId = decoded.sub;
          req.session.userEmail = appEmail;
          req.session.userName = decoded.name;
          req.session.userRole = decoded.role;
          
          console.log('✅ Auto-login successful for:', appEmail);
          
          // Redirect to dashboard or return URL
          const returnUrl = req.query.return_url || '/dashboard';
          return res.redirect(returnUrl);
          
        } catch (loginError) {
          console.error('Auto-login failed:', loginError);
          // Fallback: Still create session even if auto-login fails
          req.session.userId = decoded.sub;
          req.session.userEmail = appEmail;
          req.session.userName = decoded.name;
          req.session.userRole = decoded.role;
          
          const returnUrl = req.query.return_url || '/dashboard';
          return res.redirect(returnUrl);
        }
      } else {
        // No credentials in token, just create session
        req.session.userId = decoded.sub;
        req.session.userEmail = decoded.email;
        req.session.userName = decoded.name;
        req.session.userRole = decoded.role;
        
        const returnUrl = req.query.return_url || '/dashboard';
        return res.redirect(returnUrl);
      }
    });
  } catch (error) {
    console.error('SSO login error:', error);
    return res.status(500).json({ 
      message: 'SSO login failed',
      ssoLoginUrl: '${ssoPortalUrl}/login'
    });
  }
});

// SSO Logout endpoint
app.post('/sso/logout', (req, res) => {
  req.session.destroy();
  res.json({ message: 'Logged out successfully' });
});

module.exports = { ssoAuth, verifyTokenWithAPI };
`;

    return integrationCode;
  }

  // Test SSO integration for an application
  async testSSOIntegration(appId) {
    try {
      const app = await App.findById(appId);
      if (!app) {
        return { supported: false, reason: 'App not found' };
      }

      // Check if app has SSO endpoints
      const ssoEndpoints = [
        '/sso/login',
        '/api/sso/login',
        '/auth/sso'
      ];

      // For now, assume all apps can be integrated
      return {
        supported: true,
        reason: 'SSO integration available',
        endpoints: ssoEndpoints,
        integrationCode: this.generateAppIntegration(app)
      };

    } catch (error) {
      return {
        supported: false,
        reason: `Error testing SSO integration: ${error.message}`
      };
    }
  }
}

module.exports = new SSOAuthService();


