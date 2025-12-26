const jwt = require('jsonwebtoken');
const User = require('../models/User');
const jwtKeyManager = require('../utils/jwtKeys');

const protect = async (req, res, next) => {
  try {
    // Try to get token from multiple sources
    let token = req.cookies?.accessToken || 
                req.cookies?.token ||
                req.body?.token ||
                req.query?.token;
    
    // Try Authorization header (Bearer token)
    if (!token && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        token = authHeader.replace('Bearer ', '');
      } else {
        token = authHeader; // Fallback: use entire header value
      }
    }

    // Log for debugging (can be verbose, but helpful for troubleshooting)
    const isMeEndpoint = req.path === '/me' || req.path.endsWith('/me');
    if (isMeEndpoint) {
      console.log(`🔐 /me endpoint called - Method: ${req.method}, Token present: ${!!token}, Origin: ${req.get('origin') || 'none'}`);
    } else {
      console.log('🔐 Auth check for:', req.path, 'Token present:', !!token);
    }

    if (!token) {
      if (isMeEndpoint) {
        console.log('❌ /me endpoint called without token');
      } else {
        console.log('❌ No token found for:', req.path);
      }
      return res.status(401).json({ 
        message: 'Not authorized, no token',
        error: 'NO_TOKEN',
        path: req.path
      });
    }

    // First, decode the token header to get the key ID
    let decodedHeader;
    try {
      decodedHeader = jwt.decode(token, { complete: true });
      if (!decodedHeader) {
        throw new Error('Token decode returned null');
      }
    } catch (error) {
      console.error('❌ Token decode error:', error.message);
      return res.status(401).json({ 
        message: 'Invalid token format',
        error: 'INVALID_TOKEN_FORMAT'
      });
    }

    // SECURITY: Validate token signature using key ID from header
    let decoded;
    
    // CRITICAL: Token MUST have a key ID in the header
    if (!decodedHeader || !decodedHeader.header || !decodedHeader.header.kid) {
      console.error('❌ Token missing key ID (kid) in header');
      return res.status(401).json({ 
        message: 'Invalid token: Missing key ID',
        error: 'INVALID_TOKEN_FORMAT'
      });
    }

    const tokenKeyId = decodedHeader.header.kid;
    console.log(`🔍 Validating token with key ID: ${tokenKeyId}`);

    // SECURITY: Validate algorithm - only RS256 is allowed
    if (decodedHeader.header.alg !== 'RS256') {
      console.error(`❌ Invalid token algorithm: ${decodedHeader.header.alg} (expected RS256)`);
      return res.status(401).json({ 
        message: 'Invalid token: Unsupported algorithm',
        error: 'INVALID_TOKEN_ALGORITHM'
      });
    }

    try {
      // Try to get the public key for the key ID specified in the token
      const publicKey = jwtKeyManager.getPublicKey(tokenKeyId);
      
      // SECURITY: Standard JWT verification with fixed audience 'sso-apps'
      // This matches the audience used during token issuance for standard login tokens
      // OAuth tokens (with client_id as audience) are validated separately in OAuth middleware
      decoded = jwt.verify(token, publicKey, { 
        algorithms: ['RS256'], // Only RS256
        issuer: 'sso-portal',
        audience: 'sso-apps', // Standard string audience (matches token issuance)
        clockTolerance: 300 // 5 minutes clock skew tolerance
      });
      
      console.log(`✅ Token validated successfully with key ${tokenKeyId}`);
      
    } catch (verifyError) {
      // CRITICAL: Distinguish between signature errors and claim validation errors
      // Signature errors: Try other keys (key rotation scenario)
      // Claim errors (aud, iss, exp): Fail immediately (no point trying other keys)
      
      const isSignatureError = verifyError.name === 'JsonWebTokenError' && 
                               (verifyError.message.includes('signature') || 
                                verifyError.message.includes('invalid signature'));
      
      const isClaimError = verifyError.name === 'TokenExpiredError' ||
                          verifyError.name === 'JsonWebTokenError' && 
                          (verifyError.message.includes('audience') ||
                           verifyError.message.includes('issuer') ||
                           verifyError.message.includes('expired'));
      
      if (isClaimError) {
        // Claim validation failed - don't try other keys, fail immediately
        console.error(`❌ Token claim validation failed: ${verifyError.message}`);
        console.error(`   Error type: ${verifyError.name}`);
        console.error(`   Token key ID: ${tokenKeyId}`);
        
        if (verifyError.name === 'TokenExpiredError') {
          return res.status(401).json({ 
            message: 'Token expired',
            error: 'TOKEN_EXPIRED'
          });
        } else {
          return res.status(401).json({ 
            message: `Token validation failed: ${verifyError.message}`,
            error: 'INVALID_TOKEN_CLAIMS'
          });
        }
      }
      
      // Signature error - try other keys (key rotation scenario)
      if (isSignatureError) {
        console.warn(`⚠️ Token signature validation failed with key ${tokenKeyId}: ${verifyError.message}`);
        console.log(`🔍 Attempting to validate with other available keys (key rotation scenario)...`);
        
        const availableKeyIds = jwtKeyManager.getAvailableKeyIds();
        console.log(`🔍 Available keys: ${availableKeyIds.join(', ')}`);
        
        let validationSuccess = false;
        for (const keyId of availableKeyIds) {
          // Skip the key we already tried
          if (keyId === tokenKeyId) {
            continue;
          }
          
          try {
            const publicKey = jwtKeyManager.getPublicKey(keyId);
            // Use standard audience validation (same as primary attempt)
            decoded = jwt.verify(token, publicKey, { 
              algorithms: ['RS256'],
              issuer: 'sso-portal',
              audience: 'sso-apps', // Standard string audience
              clockTolerance: 300
            });
            console.log(`✅ Token validated with alternative key: ${keyId}`);
            validationSuccess = true;
            break;
          } catch (err) {
            // Continue trying other keys
            continue;
          }
        }
        
        if (!validationSuccess || !decoded) {
          console.error('❌ Token validation failed: Invalid signature after trying all keys');
          console.error(`   Token key ID: ${tokenKeyId}`);
          console.error(`   Available keys: ${availableKeyIds.join(', ')}`);
          console.error(`   Verification error: ${verifyError.message}`);
          
          return res.status(401).json({ 
            message: 'Invalid token signature',
            error: 'INVALID_TOKEN_SIGNATURE'
          });
        }
      } else {
        // Unknown error type - fail immediately
        console.error(`❌ Token validation failed: ${verifyError.message}`);
        console.error(`   Error type: ${verifyError.name}`);
        return res.status(401).json({ 
          message: `Token validation failed: ${verifyError.message}`,
          error: 'INVALID_TOKEN'
        });
      }
    }
    
    // CRITICAL SECURITY: Check if token is revoked
    const RevokedToken = require('../models/RevokedToken');
    const isRevoked = await RevokedToken.isRevoked(token);
    if (isRevoked) {
      console.error(`❌ Token validation failed: Token has been revoked`);
      return res.status(401).json({ 
        message: 'Token has been revoked',
        error: 'TOKEN_REVOKED'
      });
    }
    
    // Check if user still exists and is active
    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) {
      console.error(`❌ User not found or inactive: ${decoded.sub}`);
      return res.status(401).json({ 
        message: 'User not found or inactive',
        error: 'USER_INACTIVE'
      });
    }

    // Attach user info to request
    req.user = {
      id: user._id,
      employeeId: user.employeeId || user._id.toString(), // Fallback to user ID if no employeeId
      role: user.role,
      email: user.email,
      name: user.name,
      department: user.department,
      position: user.position
    };
    
    // PHASE 4: Update session activity (if session tracking is enabled)
    // This is done asynchronously to not block the request
    setImmediate(async () => {
      try {
        const UserSession = require('../models/UserSession');
        const tokenId = decoded.jti || null;
        
        if (tokenId) {
          // Try to find session by token ID and update activity
          const session = await UserSession.findOne({ tokenId, revoked: false });
          if (session && session.isValid()) {
            await session.updateActivity();
          }
        }
      } catch (sessionError) {
        // Don't log errors for session updates - they're not critical
        // console.error('Error updating session activity:', sessionError);
      }
    });
    
    next();
  } catch (error) {
    // SECURITY: All authentication failures return 401, not 500
    // Only return 500 for actual server errors (not auth failures)
    
    if (error.name === 'TokenExpiredError') {
      console.error('❌ Token expired');
      return res.status(401).json({ 
        message: 'Token expired',
        error: 'TOKEN_EXPIRED'
      });
    } else if (error.name === 'JsonWebTokenError') {
      console.error('❌ JWT error:', error.message);
      return res.status(401).json({ 
        message: 'Invalid token',
        error: 'INVALID_TOKEN'
      });
    } else if (error.message && (
      error.message.includes('Invalid token') ||
      error.message.includes('Token') ||
      error.message.includes('signature') ||
      error.message.includes('revoked')
    )) {
      // Authentication-related errors
      console.error('❌ Auth error:', error.message);
      return res.status(401).json({ 
        message: error.message || 'Authentication failed',
        error: 'AUTH_ERROR'
      });
    }
    
    // Only return 500 for actual server errors (unexpected errors)
    console.error('❌ Auth middleware unexpected error:', error.message);
    console.error('Stack:', error.stack);
    res.status(500).json({ 
      message: 'Server error',
      error: 'AUTH_MIDDLEWARE_ERROR'
    });
  }
};

const requireAdmin = (req, res, next) => {
  console.log('👑 Admin check for:', req.path, 'User role:', req.user?.role);
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    console.log('❌ Admin access denied for:', req.path, 'User:', req.user?.email);
    res.status(403).json({ message: 'Access denied. Admin privileges required.' });
  }
};

const requireRole = (...roles) => {
  return (req, res, next) => {
    if (req.user && roles.includes(req.user.role)) {
      next();
    } else {
      res.status(403).json({ 
        message: `Access denied. Required roles: ${roles.join(', ')}` 
      });
    }
  };
};

module.exports = { protect, requireAdmin, requireRole };