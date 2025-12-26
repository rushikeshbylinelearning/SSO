const ssoAuthService = require('../services/ssoAuthService');
const autoLoginService = require('../services/autoLoginService');
const User = require('../models/User');
const App = require('../models/App');

// POST /api/sso/authenticate - Perform SSO authentication
exports.authenticate = async (req, res) => {
  try {
    const { appId, returnUrl } = req.body;
    const userId = req.user.id;

    if (!appId) {
      return res.status(400).json({
        success: false,
        message: 'Application ID is required',
        error: 'MISSING_APP_ID'
      });
    }

    console.log(`🚀 SSO authentication request for user ${userId} to app ${appId}`);

    // Perform SSO authentication
    const result = await ssoAuthService.performSSOAuthentication(appId, userId, { returnUrl });

    if (result.success) {
      res.json({
        success: true,
        ssoToken: result.ssoToken,
        authenticatedUrl: result.authenticatedUrl,
        user: result.user,
        app: result.app,
        expiresAt: result.expiresAt,
        message: result.message
      });
    } else {
      res.status(400).json({
        success: false,
        error: result.error,
        message: 'SSO authentication failed'
      });
    }

  } catch (error) {
    console.error('Error during SSO authentication:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: 'SSO_AUTH_ERROR'
    });
  }
};

// GET /api/sso/validate - Validate SSO token
exports.validateToken = async (req, res) => {
  try {
    const { token, appId } = req.query;

    if (!token || !appId) {
      return res.status(400).json({
        success: false,
        message: 'Token and app ID are required',
        error: 'MISSING_PARAMETERS'
      });
    }

    console.log(`🔍 Validating SSO token for app ${appId}`);

    // Validate the SSO token
    const result = await ssoAuthService.validateSSOCallback(token, appId);

    if (result.success) {
      res.json({
        success: true,
        user: result.user,
        app: result.app,
        message: 'SSO token validated successfully'
      });
    } else {
      res.status(401).json({
        success: false,
        error: result.error,
        message: 'Invalid SSO token'
      });
    }

  } catch (error) {
    console.error('Error validating SSO token:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: 'TOKEN_VALIDATION_ERROR'
    });
  }
};

// POST /api/sso/launch - Launch application with SSO
exports.launchApp = async (req, res) => {
  try {
    const { appId, method = 'sso' } = req.body;
    const userId = req.user.id;

    if (!appId) {
      return res.status(400).json({
        success: false,
        message: 'Application ID is required',
        error: 'MISSING_APP_ID'
      });
    }

    console.log(`🚀 Launching app ${appId} for user ${userId} using method: ${method}`);

    if (method === 'sso') {
      // Use SSO authentication
      const result = await ssoAuthService.performSSOAuthentication(appId, userId);
      
      if (result.success) {
        // Get user for logging
        const user = await User.findById(userId);
        console.log("✅ SSO launch token created for user:", user?.email || userId);
        
        // Decode token to verify audience
        const jwt = require('jsonwebtoken');
        const decodedToken = jwt.decode(result.ssoToken);
        console.log("✅ SSO launch token created with audience:", decodedToken?.aud || 'NOT SET');
        
        res.json({
          success: true,
          redirectUrl: result.authenticatedUrl,
          ssoToken: result.ssoToken,
          method: 'sso',
          message: 'SSO authentication successful'
        });
      } else {
        // Fallback to auto-login
        console.log('⚠️ SSO failed, falling back to auto-login');
        const autoLoginResult = await autoLoginService.performAutoLogin(userId, appId);
        
        if (autoLoginResult.success) {
          res.json({
            success: true,
            redirectUrl: autoLoginResult.redirectUrl,
            credentials: autoLoginResult.credentials,
            method: autoLoginResult.loginMethod,
            message: 'Auto-login successful'
          });
        } else {
          res.status(400).json({
            success: false,
            error: autoLoginResult.error,
            message: 'Both SSO and auto-login failed'
          });
        }
      }
    } else {
      // Use traditional auto-login
      const result = await autoLoginService.performAutoLogin(userId, appId);
      
      if (result.success) {
        res.json({
          success: true,
          redirectUrl: result.redirectUrl,
          credentials: result.credentials,
          sessionToken: result.sessionToken,
          method: result.loginMethod,
          message: result.message
        });
      } else {
        res.status(400).json({
          success: false,
          error: result.error,
          message: 'Auto-login failed'
        });
      }
    }

  } catch (error) {
    console.error('Error launching application:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: 'APP_LAUNCH_ERROR'
    });
  }
};

// GET /api/sso/integration/:appId - Get SSO integration code for app
exports.getIntegrationCode = async (req, res) => {
  try {
    const { appId } = req.params;

    console.log(`📋 Getting SSO integration code for app ${appId}`);

    const app = await App.findById(appId);
    if (!app) {
      return res.status(404).json({
        success: false,
        message: 'Application not found',
        error: 'APP_NOT_FOUND'
      });
    }

    const integrationCode = ssoAuthService.generateAppIntegration(app);

    res.json({
      success: true,
      app: {
        id: app.id,
        name: app.name,
        url: app.appUrl
      },
      integrationCode: integrationCode,
      endpoints: [
        '/sso/login',
        '/api/sso/login',
        '/auth/sso'
      ],
      message: 'SSO integration code generated'
    });

  } catch (error) {
    console.error('Error getting integration code:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: 'INTEGRATION_ERROR'
    });
  }
};

// POST /api/sso/test - Test SSO integration
exports.testIntegration = async (req, res) => {
  try {
    const { appId } = req.body;

    if (!appId) {
      return res.status(400).json({
        success: false,
        message: 'Application ID is required',
        error: 'MISSING_APP_ID'
      });
    }

    console.log(`🧪 Testing SSO integration for app ${appId}`);

    const result = await ssoAuthService.testSSOIntegration(appId);

    res.json({
      success: result.supported,
      supported: result.supported,
      reason: result.reason,
      endpoints: result.endpoints,
      integrationCode: result.integrationCode,
      message: result.supported ? 'SSO integration is supported' : 'SSO integration not supported'
    });

  } catch (error) {
    console.error('Error testing SSO integration:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: 'TEST_ERROR'
    });
  }
};

// GET /api/sso/apps - Get user's apps with SSO support
exports.getUserApps = async (req, res) => {
  try {
    const userId = req.user.id;

    console.log(`📱 Getting SSO-enabled apps for user ${userId}`);

    // Get user's accessible applications
    const user = await User.findById(userId).populate('accessibleApps');
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        error: 'USER_NOT_FOUND'
      });
    }

    const apps = user.accessibleApps.map(app => ({
      id: app.id,
      name: app.name,
      description: app.description,
      url: app.appUrl,
      isActive: app.isActive,
      supportsSSO: true, // Assume all apps support SSO
      category: app.category,
      icon: app.icon,
      color: app.color
    }));

    res.json({
      success: true,
      apps: apps,
      message: 'SSO-enabled apps retrieved successfully'
    });

  } catch (error) {
    console.error('Error getting user apps:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: 'APPS_ERROR'
    });
  }
};


