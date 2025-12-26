const User = require('../models/User');
const App = require('../models/App');
const AppCredential = require('../models/AppCredential');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { validationResult } = require('express-validator');
const jwtKeyManager = require('../utils/jwtKeys');
const autoLoginService = require('../services/autoLoginService');
const TokenIssuer = require('../utils/tokenIssuer');

// --- HELPER FUNCTIONS ---
// DEPRECATED: Use TokenIssuer.issueAccessToken() instead
// This function is kept for backward compatibility but now delegates to TokenIssuer
const generateAccessToken = (user) => {
  // SECURITY: Use unified token issuer to ensure consistency
  return TokenIssuer.issueAccessToken(user, {
    audience: 'sso-apps',
    expiresIn: '15m'
  });
};


// --- CONTROLLER EXPORTS ---

// POST /api/auth/register - Register a new user (Admin only)
exports.register = async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const { employeeId, name, email, password, role = 'employee', department, position } = req.body;

    // Generate employee ID if not provided
    let finalEmployeeId = employeeId;
    if (!finalEmployeeId) {
      // Find the highest existing employee ID for this role
      const existingUsers = await User.find({ 
        role,
        employeeId: { $exists: true, $ne: null }
      }).sort({ employeeId: -1 });
      
      const prefix = role === 'admin' ? 'ADM' : 'EMP';
      let nextNumber = 1;
      
      if (existingUsers.length > 0) {
        const lastEmployeeId = existingUsers[0].employeeId;
        const match = lastEmployeeId.match(new RegExp(`^${prefix}(\\d+)$`));
        if (match) {
          nextNumber = parseInt(match[1]) + 1;
        }
      }
      
      finalEmployeeId = `${prefix}${String(nextNumber).padStart(3, '0')}`;
    }

    // IMPORTANT: Save email exactly as typed (only lowercase, no normalization)
    // Email normalization removes dots from Gmail addresses, which we don't want
    const emailToSave = email.trim().toLowerCase();

    // Check if user already exists by email or employeeId
    const existingUser = await User.findOne({ 
      $or: [
        { email: emailToSave },
        { employeeId: finalEmployeeId.toUpperCase() }
      ]
    });
    if (existingUser) {
      return res.status(400).json({ message: 'User with this email or employee ID already exists' });
    }

    // Create new user
    const user = new User({
      employeeId: finalEmployeeId.toUpperCase(),
      name,
      email: emailToSave, // Save exactly as typed (lowercase only)
      passwordHash: password, // Will be hashed by pre-save middleware
      role,
      department,
      position
    });

    await user.save();

    // Return user data without password
    res.status(201).json({
      _id: user._id,
      employeeId: user.employeeId,
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      position: user.position,
      createdAt: user.createdAt
    });
  } catch (error) {
    console.error('Error during registration:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};

exports.login = async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.log('❌ Login validation failed:', errors.array());
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const { email, password } = req.body;
    console.log(`🔐 Login attempt for: ${email}`);

    // Find user by email (case insensitive)
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      console.log(`❌ User not found: ${email}`);
      // Don't reveal if user exists - generic error message
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    // CRITICAL SECURITY: Check if account is locked
    if (user.isLocked()) {
      const lockUntil = user.lockUntil.toISOString();
      console.log(`🔒 Login attempt for locked account: ${email} (locked until ${lockUntil})`);
      return res.status(423).json({ 
        message: 'Account is temporarily locked due to multiple failed login attempts',
        error: 'ACCOUNT_LOCKED',
        lockUntil: lockUntil,
        retryAfter: Math.ceil((user.lockUntil.getTime() - Date.now()) / 1000 / 60) // minutes
      });
    }

    // Check if user is active
    if (!user.isActive) {
      console.log(`❌ Inactive user login attempt: ${email}`);
      return res.status(401).json({ message: 'Account is deactivated' });
    }

    // Compare password using the new method
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      console.log(`❌ Invalid password for: ${email}`);
      
      // CRITICAL SECURITY: Handle failed login attempt
      const isNowLocked = await user.handleFailedLogin();
      
      if (isNowLocked) {
        // TODO: Send email notification about account lockout
        console.log(`🔒 Account locked after failed login attempt: ${email}`);
        return res.status(423).json({ 
          message: 'Account has been locked due to multiple failed login attempts. Please try again later.',
          error: 'ACCOUNT_LOCKED',
          lockUntil: user.lockUntil.toISOString(),
          retryAfter: 30 // minutes
        });
      }
      
      // Return generic error (don't reveal if account exists)
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    // CRITICAL SECURITY: Reset failed login attempts on successful login
    await user.resetFailedLoginAttempts();

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    const accessToken = generateAccessToken(user);
    
    // PHASE 4: Create user session for tracking
    const UserSession = require('../models/UserSession');
    try {
      // Extract token ID (jti) if available
      const jwt = require('jsonwebtoken');
      const decoded = jwt.decode(accessToken);
      const tokenId = decoded?.jti || null;
      
      // Create session
      await UserSession.createSession(
        user._id,
        tokenId,
        {
          userAgent: req.get('user-agent') || 'Unknown',
          ipAddress: req.ip || req.connection.remoteAddress || 'Unknown'
        },
        15, // 15 minutes (matches token expiration)
        null, // clientId (standard login)
        'standard' // sessionType
      );
      
      // Enforce concurrent session limit (default: 5 sessions)
      const maxSessions = parseInt(process.env.MAX_CONCURRENT_SESSIONS || '5');
      await UserSession.enforceConcurrentLimit(user._id, maxSessions);
    } catch (sessionError) {
      console.error('Error creating user session:', sessionError);
      // Don't fail login if session creation fails, but log it
    }
    
    console.log(`✅ Login successful for: ${user.name} (${user.email}) - Role: ${user.role}`);

    // Set secure cookies with dev-safe options
    // For cross-site cookies in production you need SameSite=None + Secure=true + HTTPS
    // For local development use sameSite: 'lax' and secure: false
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',         // false in dev
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
      domain: process.env.COOKIE_DOMAIN || (process.env.NODE_ENV === 'production' ? undefined : undefined)
      // If COOKIE_DOMAIN is not set, don't set domain (browser will use current domain)
    };

    res.cookie('accessToken', accessToken, {
      ...cookieOptions,
      maxAge: 15 * 60 * 1000, // 15 minutes
    });

    // Return user data and token for localStorage storage
    res.json({
      ...user.getPublicProfile(),
      token: accessToken // Include token in response for localStorage
    });
  } catch (error) {
    console.error('Error during login:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
};

// GET /api/auth/me - Get the current logged-in user
exports.getMe = async (req, res) => {
  try {
    console.log(`📋 /me endpoint - User ID: ${req.user?.id}, Email: ${req.user?.email}`);
    const user = await User.findById(req.user.id);
    if (!user) {
      console.error(`❌ User not found in database: ${req.user.id}`);
      return res.status(404).json({ 
        message: 'User not found',
        error: 'USER_NOT_FOUND'
      });
    }
    console.log(`✅ /me endpoint - Returning user profile for: ${user.email}`);
    res.json(user.getPublicProfile());
  } catch (error) {
    console.error('❌ Error getting user profile:', error);
    console.error('Stack:', error.stack);
    res.status(500).json({ 
      message: 'Server error',
      error: 'GET_ME_ERROR'
    });
  }
};

// PUT /api/auth/profile - Update user profile
exports.updateProfile = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const { name, department, position, avatar } = req.body;
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Update allowed fields
    if (name) user.name = name;
    if (department) user.department = department;
    if (position) user.position = position;
    if (avatar) user.avatar = avatar;

    await user.save();
    res.json(user.getPublicProfile());
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/auth/change-password - Change user password
exports.changePassword = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify current password
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    // Update password
    user.passwordHash = newPassword; // Will be hashed by pre-save middleware
    await user.save();

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Error changing password:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.logout = async (req, res) => {
  try {
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
      domain: process.env.COOKIE_DOMAIN || undefined
      // If COOKIE_DOMAIN is not set, don't set domain (browser will use current domain)
    };

    // CRITICAL SECURITY: Revoke token on logout
    let token = req.cookies?.accessToken || 
                req.headers.authorization?.replace('Bearer ', '') ||
                req.body?.token;
    
    if (token && req.user) {
      const RevokedToken = require('../models/RevokedToken');
      try {
        await RevokedToken.revokeToken(
          token, 
          req.user.id, 
          'logout',
          req.ip || req.connection.remoteAddress
        );
        console.log(`🔒 Token revoked on logout for user ${req.user.id}`);
      } catch (revokeError) {
        console.error('Error revoking token on logout:', revokeError);
        // Continue with logout even if revocation fails
      }
      
      // PHASE 4: Revoke all user sessions (global logout)
      const UserSession = require('../models/UserSession');
      let revokedSessions = [];
      try {
        // Get sessions before revoking (for backchannel logout)
        revokedSessions = await UserSession.find({
          userId: req.user.id,
          revoked: false,
          expiresAt: { $gt: new Date() }
        });
        
        await UserSession.revokeUserSessions(req.user.id, 'user_logout');
        console.log(`🔒 Revoked all user sessions on logout for user ${req.user.id}`);
        
        // PHASE 4: Send OIDC backchannel logout (best effort, don't block logout)
        if (revokedSessions.length > 0) {
          setImmediate(async () => {
            try {
              const BackchannelLogoutService = require('../services/backchannelLogout');
              await BackchannelLogoutService.sendBackchannelLogout(req.user, revokedSessions);
            } catch (bclError) {
              console.warn('Backchannel logout error (non-blocking):', bclError.message);
            }
          });
        }
      } catch (sessionError) {
        console.error('Error revoking user sessions on logout:', sessionError);
      }
      
      // Also revoke auto-login sessions (legacy)
      const Session = require('../models/Session');
      try {
        await Session.revokeUserSessions(req.user.id);
      } catch (sessionError) {
        console.error('Error revoking auto-login sessions on logout:', sessionError);
      }
    }

    res.clearCookie('accessToken', cookieOptions);

    // Query for all active applications with ssoLogoutUrl
    const App = require('../models/App');
    const apps = await App.find({ 
      isActive: true,
      ssoLogoutUrl: { $exists: true, $ne: null, $ne: '' }
    }).select('ssoLogoutUrl');

    // Extract logout URLs
    const logoutUrls = apps.map(app => app.ssoLogoutUrl).filter(url => url);

    res.status(200).json({ 
      message: 'Logged out successfully', 
      logoutUrls 
    });
  } catch (error) {
    console.error('Error during logout:', error);
    // Even if there's an error getting logout URLs, still clear cookies
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
      domain: process.env.COOKIE_DOMAIN || undefined
      // If COOKIE_DOMAIN is not set, don't set domain (browser will use current domain)
    };

    res.clearCookie('accessToken', cookieOptions);
    
    res.status(200).json({ 
      message: 'Logged out successfully', 
      logoutUrls: [] 
    });
  }
};


// GET /api/auth/userinfo - OpenID Connect userinfo endpoint
// Supports both Bearer token (OAuth 2.0) and cookie-based authentication
exports.userinfo = async (req, res) => {
  try {
    // SECURITY: Validate token if provided via Authorization header (OAuth 2.0)
    // Otherwise, use req.user from protect middleware (cookie-based)
    let userId = req.user?.id;
    
    // If token provided in Authorization header, validate it
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '');
      const jwt = require('jsonwebtoken');
      const jwtKeyManager = require('../utils/jwtKeys');
      
      try {
        const decodedHeader = jwt.decode(token, { complete: true });
        if (decodedHeader && decodedHeader.header.kid) {
          const publicKey = jwtKeyManager.getPublicKey(decodedHeader.header.kid);
          const decoded = jwt.verify(token, publicKey, {
            algorithms: ['RS256'],
            issuer: 'sso-portal',
            clockTolerance: 300
          });
          
          // Check revocation
          const RevokedToken = require('../models/RevokedToken');
          const isRevoked = await RevokedToken.isRevoked(token);
          if (isRevoked) {
            return res.status(401).json({
              error: 'invalid_token',
              error_description: 'Token has been revoked'
            });
          }
          
          userId = decoded.sub;
        }
      } catch (tokenError) {
        return res.status(401).json({
          error: 'invalid_token',
          error_description: 'Invalid or expired token'
        });
      }
    }
    
    if (!userId) {
      return res.status(401).json({
        error: 'unauthorized',
        error_description: 'Authentication required'
      });
    }
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ 
        error: 'user_not_found',
        error_description: 'User not found' 
      });
    }

    // Return OpenID Connect compliant userinfo
    // Standard claims per OIDC spec
    res.json({
      sub: user._id.toString(),
      name: user.name,
      email: user.email,
      email_verified: true,
      preferred_username: user.email,
      // Custom claims
      employeeId: user.employeeId || user._id.toString(),
      role: user.role,
      department: user.department,
      position: user.position,
      picture: user.avatar,
      updated_at: Math.floor(user.updatedAt.getTime() / 1000)
    });
  } catch (error) {
    console.error('Error getting userinfo:', error);
    res.status(500).json({ 
      error: 'server_error',
      error_description: 'An error occurred while retrieving user information'
    });
  }
};

// POST /api/auth/verify - Verify token for external applications (alias for validate)
exports.verify = async (req, res) => {
  // Forward to validate function
  return exports.validate(req, res);
};

// POST /api/auth/validate - Validate token for service providers
exports.validate = async (req, res) => {
  try {
    // Support multiple token sources
    let token = req.headers.authorization?.replace('Bearer ', '') || 
                req.query.sso_token || 
                req.query.token || 
                req.body.sso_token || 
                req.body.token;
    
    if (!token) {
      console.log('❌ Token validation failed: No token provided');
      return res.status(401).json({ 
        valid: false, 
        message: 'No token provided',
        error: 'MISSING_TOKEN'
      });
    }
    
    console.log(`🔍 Token validation request - Token: ${token.substring(0, 20)}...`);

    // First, decode the token header to get the key ID
    let decodedHeader;
    try {
      decodedHeader = jwt.decode(token, { complete: true });
      if (!decodedHeader || !decodedHeader.header.kid) {
        throw new Error('Token missing key ID');
      }
    } catch (error) {
      console.log('❌ Token validation failed: Invalid token format');
      return res.status(401).json({ 
        valid: false, 
        message: 'Invalid token format',
        error: 'MALFORMED_TOKEN'
      });
    }

    // Try to validate with the specific key ID first
    let decoded;
    let validationError;
    
    try {
      const publicKey = jwtKeyManager.getPublicKey(decodedHeader.header.kid);
      decoded = jwt.verify(token, publicKey, { 
        algorithms: ['RS256'],
        issuer: 'sso-portal',
        audience: (aud) => {
          // Allow both general audience and specific app audience
          return aud === 'sso-apps' || typeof aud === 'string';
        }
      });
    } catch (error) {
      validationError = error;
      console.log(`⚠️ Failed to validate with key ${decodedHeader.header.kid}, trying other keys...`);
      
      // If validation fails with specific key, try all available keys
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
          console.log(`✅ Token validated with key: ${keyId}`);
          break;
        } catch (err) {
          // Continue trying other keys
          continue;
        }
      }
      
      // If we still haven't validated the token
      if (!decoded) {
        console.log('❌ Token validation failed: Invalid signature');
        return res.status(401).json({ 
          valid: false, 
          message: 'Invalid token signature',
          error: 'INVALID_SIGNATURE'
        });
      }
    }

    // Verify user still exists and is active
    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) {
      console.log(`❌ Token validation failed: User not found or inactive - ${decoded.sub}`);
      return res.status(401).json({ 
        valid: false, 
        message: 'User not found or inactive',
        error: 'USER_INACTIVE'
      });
    }

    console.log(`✅ Token validation successful for: ${user.name} (${user.email}) - App: ${decoded.app?.name || 'N/A'}`);

    res.json({
      valid: true,
      user: {
        id: user._id.toString(),
        employeeId: user.employeeId || user._id.toString(), // Fallback to user ID if no employeeId
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department,
        position: user.position
      },
      token: {
        sub: decoded.sub,
        employeeId: decoded.employeeId,
        iss: decoded.iss,
        aud: decoded.aud,
        iat: decoded.iat,
        exp: decoded.exp
      },
      app: decoded.app || null
    });
  } catch (error) {
    console.error('Error validating token:', error);
    
    let errorMessage = 'Invalid token';
    let errorCode = 'INVALID_TOKEN';
    
    if (error.name === 'TokenExpiredError') {
      errorMessage = 'Token has expired';
      errorCode = 'TOKEN_EXPIRED';
    } else if (error.name === 'JsonWebTokenError') {
      errorMessage = 'Malformed token';
      errorCode = 'MALFORMED_TOKEN';
    }
    
    res.status(401).json({ 
      valid: false, 
      message: errorMessage,
      error: errorCode
    });
  }
};

// POST /api/auth/sso-login - Exchange SSO token for JWT session
// SECURITY: This endpoint is ONLY for SSO redirect tokens (one-time use from external apps)
// DO NOT use this endpoint with stored access tokens - use /auth/me for that
// Access tokens should be validated via the protect middleware, not this endpoint
exports.ssoLogin = async (req, res) => {
  try {
    // Get SSO token from request
    // SECURITY: Prefer body parameter for SSO tokens (from redirect flows)
    // Authorization header may contain access tokens which should use /auth/me instead
    let ssoToken = req.body.sso_token || 
                   req.body.token ||
                   req.query.sso_token || 
                   req.query.token ||
                   req.headers.authorization?.replace('Bearer ', '');
    
    if (!ssoToken) {
      console.log('❌ SSO login failed: No SSO token provided');
      return res.status(401).json({ 
        message: 'SSO token required',
        error: 'MISSING_SSO_TOKEN'
      });
    }
    
    console.log(`🔍 SSO login request - Token: ${ssoToken.substring(0, 20)}...`);

    // Validate the SSO token using the same logic as the validate endpoint
    let decodedHeader;
    try {
      decodedHeader = jwt.decode(ssoToken, { complete: true });
      if (!decodedHeader || !decodedHeader.header.kid) {
        throw new Error('Token missing key ID');
      }
    } catch (error) {
      console.log('❌ SSO login failed: Invalid token format');
      return res.status(401).json({ 
        message: 'Invalid SSO token format',
        error: 'MALFORMED_TOKEN'
      });
    }

    // Try to validate with the specific key ID first
    let decoded;
    let validationError;
    const tokenKid = decodedHeader.header.kid;
    
    console.log(`🔍 Attempting to validate SSO token with key ID: ${tokenKid}`);
    
    try {
      const publicKey = jwtKeyManager.getPublicKey(tokenKid);
      decoded = jwt.verify(ssoToken, publicKey, { 
        algorithms: ['RS256'],
        issuer: 'sso-portal',
        audience: (aud) => {
          return aud === 'sso-apps' || typeof aud === 'string';
        }
      });
      console.log(`✅ SSO token validated successfully with key: ${tokenKid}`);
    } catch (error) {
      validationError = error;
      console.log(`⚠️ Failed to validate with key ${tokenKid}: ${error.name} - ${error.message}`);
      
      // Check if key exists
      const availableKeyIds = jwtKeyManager.getAvailableKeyIds();
      const keyExists = availableKeyIds.includes(tokenKid);
      
      console.log(`🔍 Key ${tokenKid} exists in system: ${keyExists}`);
      console.log(`🔍 Available keys: ${availableKeyIds.join(', ')}`);
      
      // If validation fails with specific key, try all available keys
      for (const keyId of availableKeyIds) {
        try {
          const publicKey = jwtKeyManager.getPublicKey(keyId);
          decoded = jwt.verify(ssoToken, publicKey, { 
            algorithms: ['RS256'],
            issuer: 'sso-portal',
            audience: (aud) => {
              return aud === 'sso-apps' || typeof aud === 'string';
            }
          });
          console.log(`✅ SSO token validated with alternative key: ${keyId}`);
          break;
        } catch (err) {
          // Continue trying other keys
          continue;
        }
      }
      
      if (!decoded) {
        // Provide detailed error information
        let errorMessage = 'Invalid SSO token signature';
        let errorCode = 'INVALID_SIGNATURE';
        
        if (validationError.name === 'TokenExpiredError') {
          errorMessage = 'SSO token has expired';
          errorCode = 'TOKEN_EXPIRED';
        } else if (validationError.name === 'JsonWebTokenError') {
          if (validationError.message.includes('invalid signature')) {
            errorMessage = `Invalid token signature. Key ${tokenKid} ${keyExists ? 'exists but signature mismatch' : 'not found in system'}`;
            errorCode = 'INVALID_SIGNATURE';
          } else {
            errorMessage = `Token validation failed: ${validationError.message}`;
            errorCode = 'TOKEN_VALIDATION_ERROR';
          }
        } else if (!keyExists) {
          errorMessage = `Signing key not found: ${tokenKid}. The key may have been rotated or removed.`;
          errorCode = 'KEY_NOT_FOUND';
        }
        
        console.log(`❌ SSO login failed: ${errorMessage}`);
        console.log(`   Token KID: ${tokenKid}`);
        console.log(`   Key exists: ${keyExists}`);
        console.log(`   Available keys: ${availableKeyIds.join(', ')}`);
        console.log(`   Error: ${validationError.name} - ${validationError.message}`);
        
        return res.status(401).json({ 
          message: errorMessage,
          error: errorCode,
          details: {
            tokenKid: tokenKid,
            keyExists: keyExists,
            availableKeys: availableKeyIds,
            errorType: validationError.name,
            errorMessage: validationError.message
          }
        });
      }
    }

    // Verify user still exists and is active
    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) {
      console.log(`❌ SSO login failed: User not found or inactive - ${decoded.sub}`);
      return res.status(401).json({ 
        message: 'User not found or inactive',
        error: 'USER_INACTIVE'
      });
    }

    console.log(`✅ SSO login successful for: ${user.name} (${user.email}) - Role: ${user.role}`);

    // Generate JWT access token
    const accessToken = generateAccessToken(user);

    // Set secure cookies with dev-safe options
    const cookieOptions = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
      domain: process.env.COOKIE_DOMAIN || undefined
      // If COOKIE_DOMAIN is not set, don't set domain (browser will use current domain)
    };

    res.cookie('accessToken', accessToken, {
      ...cookieOptions,
      maxAge: 15 * 60 * 1000, // 15 minutes
    });

    // Return user data
    res.json({
      message: 'SSO login successful',
      user: user.getPublicProfile()
    });

  } catch (error) {
    console.error('❌ Error during SSO login:', error);
    console.error('   Error name:', error.name);
    console.error('   Error message:', error.message);
    console.error('   Error stack:', error.stack);
    
    let errorMessage = 'SSO login failed';
    let errorCode = 'SSO_LOGIN_ERROR';
    let statusCode = 401;
    
    if (error.name === 'TokenExpiredError') {
      errorMessage = 'SSO token has expired. Please request a new token.';
      errorCode = 'TOKEN_EXPIRED';
      statusCode = 401;
    } else if (error.name === 'JsonWebTokenError') {
      if (error.message.includes('invalid signature')) {
        errorMessage = 'Invalid SSO token signature. The token may have been signed with a key that is no longer available.';
        errorCode = 'INVALID_SIGNATURE';
      } else if (error.message.includes('jwt malformed')) {
        errorMessage = 'Malformed SSO token. The token format is invalid.';
        errorCode = 'MALFORMED_TOKEN';
      } else {
        errorMessage = `Invalid SSO token: ${error.message}`;
        errorCode = 'INVALID_TOKEN';
      }
      statusCode = 401;
    } else if (error.message && error.message.includes('User not found')) {
      errorMessage = 'User associated with this token no longer exists or is inactive.';
      errorCode = 'USER_NOT_FOUND';
      statusCode = 401;
    } else {
      // For unexpected errors, log more details but don't expose to client
      console.error('   Unexpected error type:', typeof error);
      errorMessage = 'SSO login failed due to an unexpected error. Please try again.';
      errorCode = 'SSO_LOGIN_ERROR';
      statusCode = 500;
    }
    
    res.status(statusCode).json({ 
      message: errorMessage,
      error: errorCode,
      timestamp: new Date().toISOString()
    });
  }
};

// GET /api/auth/jwks - JSON Web Key Set endpoint
// Also handles /.well-known/jwks.json for OAuth2/OpenID Connect compatibility
exports.jwks = async (req, res) => {
  try {
    const requestOrigin = req.get('origin') || 'none';
    const requestReferer = req.get('referer') || 'none';
    const requestIP = req.ip || req.connection.remoteAddress || 'unknown';
    
    console.log('[JWKS] Request received for', req.path);
    console.log('[JWKS] Request details:', {
      method: req.method,
      path: req.path,
      url: req.url,
      origin: requestOrigin,
      referer: requestReferer,
      ip: requestIP,
      userAgent: req.get('user-agent'),
      host: req.get('host'),
      'x-forwarded-for': req.get('x-forwarded-for')
    });
    
    // Log specifically for attendance portal requests
    if (requestOrigin.includes('attendance.bylinelms.com') || requestReferer.includes('attendance.bylinelms.com')) {
      console.log('[JWKS] ✅ Attendance portal request detected for /api/auth/jwks');
    }
    
    // Before generating JWKS, ensure all keys on disk are loaded
    const keysOnDisk = jwtKeyManager.getAllKeyIdsOnDisk();
    const keysInMemory = jwtKeyManager.getAvailableKeyIds();
    const missingKeys = keysOnDisk.filter(kid => !keysInMemory.includes(kid));
    
    if (missingKeys.length > 0) {
      console.log(`[JWKS] ⚠️ Found ${missingKeys.length} key(s) on disk not in memory: ${missingKeys.join(', ')}`);
      console.log(`[JWKS] Attempting to load missing keys before generating JWKS...`);
      
      // Force reload of keys from disk by calling getJWKS which will load them
      // This ensures all valid keys are available
    }
    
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
    console.log('[JWKS] Key IDs in JWKS:', jwks.keys.map(k => k.kid).join(', '));
    console.log('[JWKS] All keys on disk:', keysOnDisk.length > 0 ? keysOnDisk.join(', ') : 'none');
    console.log('[JWKS] All keys in memory:', keysInMemory.length > 0 ? keysInMemory.join(', ') : 'none');
    console.log('[JWKS] Request origin:', req.get('origin') || 'none');
    console.log('[JWKS] Request referer:', req.get('referer') || 'none');
    
    // Log specific key check if requested
    const requestedKeyId = req.query.keyId || req.query.kid;
    if (requestedKeyId) {
      const keyInJWKS = jwks.keys.some(k => k.kid === requestedKeyId);
      if (keyInJWKS) {
        console.log(`[JWKS] ✅ Requested key ${requestedKeyId} is present in JWKS`);
      } else {
        console.warn(`[JWKS] ⚠️ Requested key ${requestedKeyId} is NOT in JWKS`);
        console.warn(`[JWKS] Available keys: ${jwks.keys.map(k => k.kid).join(', ')}`);
        
        // Check why it's missing
        const existsOnDisk = jwtKeyManager.keyExistsOnDisk(requestedKeyId);
        const inMemory = jwtKeyManager.getAvailableKeyIds().includes(requestedKeyId);
        const keyInfo = jwtKeyManager.getKeyInfo(requestedKeyId);
        
        console.warn(`[JWKS] Key ${requestedKeyId} status:`, {
          existsOnDisk,
          inMemory,
          keyInfo: keyInfo ? {
            ageDays: keyInfo.ageDays,
            isActive: keyInfo.isActive,
            createdAt: keyInfo.createdAt
          } : null
        });
      }
    }
    
    // If a token is provided in query, decode it and check if its key is in JWKS
    const tokenToCheck = req.query.token || req.query.sso_token;
    if (tokenToCheck) {
      try {
        const decoded = jwt.decode(tokenToCheck, { complete: true });
        if (decoded && decoded.header && decoded.header.kid) {
          const tokenKid = decoded.header.kid;
          const tokenKeyInJWKS = jwks.keys.some(k => k.kid === tokenKid);
          
          console.log(`[JWKS] 🔍 Token key check: kid=${tokenKid}, inJWKS=${tokenKeyInJWKS}`);
          
          if (!tokenKeyInJWKS) {
            console.error(`[JWKS] ❌ CRITICAL: Token's key ${tokenKid} is NOT in JWKS!`);
            console.error(`[JWKS] This will cause validation failures!`);
            console.error(`[JWKS] Token was issued at: ${decoded.payload?.iat ? new Date(decoded.payload.iat * 1000).toISOString() : 'unknown'}`);
            console.error(`[JWKS] Token expires at: ${decoded.payload?.exp ? new Date(decoded.payload.exp * 1000).toISOString() : 'unknown'}`);
            
            // Check key status
            const existsOnDisk = jwtKeyManager.keyExistsOnDisk(tokenKid);
            const inMemory = jwtKeyManager.getAvailableKeyIds().includes(tokenKid);
            const keyInfo = jwtKeyManager.getKeyInfo(tokenKid);
            
            console.error(`[JWKS] Missing key ${tokenKid} details:`, {
              existsOnDisk,
              inMemory,
              keyInfo: keyInfo ? {
                ageDays: keyInfo.ageDays,
                isActive: keyInfo.isActive,
                createdAt: keyInfo.createdAt?.toISOString()
              } : 'Key not found in system'
            });
          } else {
            console.log(`[JWKS] ✅ Token's key ${tokenKid} is in JWKS - token should validate`);
          }
        }
      } catch (error) {
        console.warn(`[JWKS] Could not decode token for key check:`, error.message);
      }
    }
    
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
};

// GET /api/auth/public-key - Get public key for token validation
exports.publicKey = (req, res) => {
  try {
    const publicKey = jwtKeyManager.getPublicKeyPEM();
    res.set('Content-Type', 'application/x-pem-file');
    res.send(publicKey);
  } catch (error) {
    console.error('Error getting public key:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/auth/auto-login - Perform auto-login to an application
exports.autoLogin = async (req, res) => {
  try {
    const { appId } = req.body;
    const userId = req.user.id;

    if (!appId) {
      return res.status(400).json({ 
        message: 'Application ID is required',
        error: 'MISSING_APP_ID'
      });
    }

    console.log(`🚀 Auto-login request for user ${userId} to app ${appId}`);

    // Perform auto-login
    const result = await autoLoginService.performAutoLogin(userId, appId);

    if (result.success) {
      res.json({
        success: true,
        redirectUrl: result.redirectUrl,
        credentials: result.credentials,
        sessionToken: result.sessionToken,
        message: result.message
      });
    } else {
      res.status(400).json({
        success: false,
        error: result.error,
        message: 'Auto-login failed'
      });
    }

  } catch (error) {
    console.error('Error during auto-login:', error);
    res.status(500).json({ 
      message: 'Internal server error',
      error: 'AUTO_LOGIN_ERROR'
    });
  }
};

// GET /api/auth/user-apps - Get user's accessible applications with credential status
exports.getUserApps = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Get apps accessible by user's role
    const apps = await App.findByRole(user.role);
    
    // Get user's credentials for these apps
    const credentials = await AppCredential.getUserCredentials(userId);
    
    // Create a map of app credentials for quick lookup
    const credentialMap = {};
    credentials.forEach(cred => {
      // Skip credentials where the app has been deleted or doesn't exist
      if (cred.app && cred.app._id) {
        credentialMap[cred.app._id.toString()] = {
          hasCredentials: true,
          lastUsed: cred.lastUsed,
          isActive: cred.isActive
        };
      } else {
        console.warn(`⚠️ Skipping credential ${cred._id} - referenced app not found or deleted`);
      }
    });

    // Enhance apps with credential information
    const appsWithCredentials = apps.map(app => ({
      ...app.toObject(),
      hasCredentials: credentialMap[app._id.toString()]?.hasCredentials || false,
      credentialStatus: credentialMap[app._id.toString()]?.isActive ? 'active' : 'none',
      lastUsed: credentialMap[app._id.toString()]?.lastUsed || null
    }));

    res.json({
      apps: appsWithCredentials,
      totalApps: appsWithCredentials.length,
      appsWithCredentials: appsWithCredentials.filter(app => app.hasCredentials).length
    });

  } catch (error) {
    console.error('Error getting user apps:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/auth/test-auto-login - Test auto-login capability for an app (Admin only)
exports.testAutoLogin = async (req, res) => {
  try {
    const { appId } = req.body;

    if (!appId) {
      return res.status(400).json({ 
        message: 'Application ID is required',
        error: 'MISSING_APP_ID'
      });
    }

    console.log(`🧪 Testing auto-login capability for app ${appId}`);

    const testResult = await autoLoginService.testAutoLoginCapability(appId);

    res.json({
      success: true,
      testResult
    });

  } catch (error) {
    console.error('Error testing auto-login capability:', error);
    res.status(500).json({ 
      message: 'Internal server error',
      error: 'TEST_AUTO_LOGIN_ERROR'
    });
  }
};