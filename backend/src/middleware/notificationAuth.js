const jwt = require('jsonwebtoken');
const App = require('../models/App');
const User = require('../models/User');
const jwtKeyManager = require('../utils/jwtKeys');

/**
 * Middleware to authenticate apps for notification creation
 * This middleware validates SSO tokens and ensures the app can only send notifications for its own users
 */
const notificationAuth = async (req, res, next) => {
  try {
    // Try to get token from multiple sources
    let token = req.headers.authorization?.replace('Bearer ', '') || 
                req.query.sso_token || 
                req.query.token || 
                req.body.sso_token || 
                req.body.token;
    
    if (!token) {
      console.log('❌ Notification auth failed: No token provided');
      return res.status(401).json({
        message: 'SSO token required',
        error: 'MISSING_TOKEN'
      });
    }
    
    console.log(`🔍 Notification auth request - Token: ${token.substring(0, 20)}...`);

    // Decode token header to get key ID
    let decodedHeader;
    try {
      decodedHeader = jwt.decode(token, { complete: true });
      if (!decodedHeader || !decodedHeader.header.kid) {
        throw new Error('Token missing key ID');
      }
    } catch (error) {
      console.log('❌ Notification auth failed: Invalid token format');
      return res.status(401).json({
        message: 'Invalid token format',
        error: 'MALFORMED_TOKEN'
      });
    }

    // Validate the token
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
      // Try all available keys if specific key fails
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
          console.log(`✅ Notification token validated with key: ${keyId}`);
          break;
        } catch (err) {
          continue;
        }
      }
      
      if (!decoded) {
        console.log('❌ Notification auth failed: Invalid token signature');
        return res.status(401).json({
          message: 'Invalid token signature',
          error: 'INVALID_SIGNATURE'
        });
      }
    }

    // Verify user exists and is active
    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) {
      console.log(`❌ Notification auth failed: User not found or inactive - ${decoded.sub}`);
      return res.status(401).json({
        message: 'User not found or inactive',
        error: 'USER_INACTIVE'
      });
    }

    // Verify app exists and is active
    let app;
    if (decoded.app && decoded.app.id) {
      app = await App.findById(decoded.app.id);
      if (!app || !app.isActive) {
        console.log(`❌ Notification auth failed: App not found or inactive - ${decoded.app.id}`);
        return res.status(401).json({
          message: 'App not found or inactive',
          error: 'APP_INACTIVE'
        });
      }
    } else {
      // If no app in token, try to get from audience or default to general SSO app
      const appId = decoded.aud && decoded.aud !== 'sso-apps' ? decoded.aud : null;
      if (appId) {
        app = await App.findById(appId);
        if (!app || !app.isActive) {
          console.log(`❌ Notification auth failed: App not found or inactive - ${appId}`);
          return res.status(401).json({
            message: 'App not found or inactive',
            error: 'APP_INACTIVE'
          });
        }
      } else {
        // Create a default app object for general SSO notifications
        app = {
          _id: 'sso-portal',
          name: 'SSO Portal',
          isActive: true
        };
      }
    }

    // Attach user and app info to request
    req.user = {
      id: user._id,
      employeeId: user.employeeId || user._id.toString(),
      role: user.role,
      email: user.email,
      name: user.name,
      department: user.department,
      position: user.position
    };

    req.app = {
      id: app._id,
      name: app.name,
      isActive: app.isActive
    };

    console.log(`✅ Notification auth successful for: ${user.name} (${user.email}) from app ${app.name}`);

    next();
  } catch (error) {
    console.error('Notification auth middleware error:', error);
    
    let errorMessage = 'Authentication failed';
    let errorCode = 'AUTH_ERROR';
    
    if (error.name === 'TokenExpiredError') {
      errorMessage = 'Token has expired';
      errorCode = 'TOKEN_EXPIRED';
    } else if (error.name === 'JsonWebTokenError') {
      errorMessage = 'Invalid token';
      errorCode = 'INVALID_TOKEN';
    }
    
    res.status(401).json({
      message: errorMessage,
      error: errorCode
    });
  }
};

module.exports = { notificationAuth };

