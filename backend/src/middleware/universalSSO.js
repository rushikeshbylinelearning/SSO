const jwt = require('jsonwebtoken');
const axios = require('axios');
const fs = require('fs').promises;
const path = require('path');

class UniversalSSO {
  constructor(options = {}) {
    this.ssoPortalUrl = options.ssoPortalUrl || process.env.SSO_PORTAL_URL || 'http://localhost:5000';
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.publicKey = null;
    this.publicKeyCache = new Map();
    this.cacheExpiry = 5 * 60 * 1000; // 5 minutes
    this.config = null;
    this.initialized = false;
  }

  // Initialize the SSO provider with configuration
  async initialize(configPath = null) {
    try {
      if (configPath) {
        const configData = await fs.readFile(configPath, 'utf8');
        this.config = JSON.parse(configData);
        this.ssoPortalUrl = this.config.sso.portalUrl;
        this.clientId = this.config.sso.clientId;
        this.clientSecret = this.config.sso.clientSecret;
      }

      // Validate configuration
      if (!this.ssoPortalUrl) {
        throw new Error('SSO Portal URL is required');
      }

      this.initialized = true;
      console.log(`🔐 Universal SSO initialized for portal: ${this.ssoPortalUrl}`);
    } catch (error) {
      console.error('Error initializing Universal SSO:', error);
      throw error;
    }
  }

  // Get public key from SSO portal with caching
  async getPublicKey() {
    const cacheKey = 'public-key';
    const cached = this.publicKeyCache.get(cacheKey);
    
    if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
      return cached.key;
    }

    try {
      const response = await axios.get(`${this.ssoPortalUrl}/api/auth/public-key`, {
        timeout: 5000,
        headers: {
          'User-Agent': 'UniversalSSO/1.0'
        }
      });
      
      const publicKey = response.data;
      this.publicKeyCache.set(cacheKey, {
        key: publicKey,
        timestamp: Date.now()
      });
      
      return publicKey;
    } catch (error) {
      console.error('Error fetching public key from SSO portal:', error);
      throw new Error('Unable to verify SSO token - SSO portal unavailable');
    }
  }

  // Validate SSO token with enhanced error handling
  async validateToken(token) {
    try {
      if (!this.initialized) {
        throw new Error('Universal SSO not initialized');
      }

      const publicKey = await this.getPublicKey();
      
      const decoded = jwt.verify(token, publicKey, {
        algorithms: ['RS256'],
        issuer: 'sso-portal',
        audience: (aud) => {
          // Allow both general audience and specific app audience
          return aud === 'sso-apps' || aud === this.clientId || typeof aud === 'string';
        }
      });

      // Additional validation
      if (!decoded.user || !decoded.employeeId) {
        throw new Error('Invalid token structure - missing user information');
      }

      return {
        valid: true,
        user: decoded.user,
        app: decoded.app,
        employeeId: decoded.employeeId,
        token: {
          sub: decoded.sub,
          employeeId: decoded.employeeId,
          iss: decoded.iss,
          aud: decoded.aud,
          iat: decoded.iat,
          exp: decoded.exp
        }
      };
    } catch (error) {
      console.error('SSO token validation error:', error);
      
      let errorMessage = 'Invalid SSO token';
      if (error.name === 'TokenExpiredError') {
        errorMessage = 'SSO token has expired';
      } else if (error.name === 'JsonWebTokenError') {
        errorMessage = 'Malformed SSO token';
      } else if (error.message.includes('unavailable')) {
        errorMessage = 'SSO portal is currently unavailable';
      }

      return {
        valid: false,
        error: errorMessage,
        details: error.message
      };
    }
  }

  // Enhanced SSO authentication middleware
  ssoAuth(options = {}) {
    return async (req, res, next) => {
      try {
        if (!this.initialized) {
          return res.status(500).json({ 
            message: 'SSO not initialized',
            error: 'SSO_PROVIDER_NOT_INITIALIZED'
          });
        }

        // Try to get token from multiple sources
        let token = this.extractToken(req);

        // If no token found, handle based on options
        if (!token) {
          return this.handleNoToken(req, res, options);
        }

        // Validate the token
        const validation = await this.validateToken(token);
        
        if (!validation.valid) {
          return this.handleInvalidToken(req, res, validation, options);
        }

        // Attach user info to request
        this.attachUserToRequest(req, validation);

        next();
      } catch (error) {
        console.error('SSO middleware error:', error);
        return this.handleMiddlewareError(req, res, error, options);
      }
    };
  }

  // Extract token from request
  extractToken(req) {
    // Try query parameter first (for SSO redirects)
    if (req.query.sso_token) {
      return req.query.sso_token;
    }

    // Try Authorization header
    if (req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        return authHeader.substring(7);
      }
    }

    // Try cookie (for web applications)
    if (req.cookies && req.cookies.sso_token) {
      return req.cookies.sso_token;
    }

    return null;
  }

  // Handle requests with no token
  handleNoToken(req, res, options) {
    const returnUrl = encodeURIComponent(req.originalUrl);
    const ssoLoginUrl = `${this.ssoPortalUrl}/login?return_url=${returnUrl}`;

    if (options.redirectToSSO !== false && !this.isAPIRequest(req)) {
      return res.redirect(ssoLoginUrl);
    } else {
      return res.status(401).json({ 
        message: 'SSO token required',
        ssoLoginUrl,
        requiresAuth: true,
        error: 'NO_TOKEN'
      });
    }
  }

  // Handle invalid tokens
  handleInvalidToken(req, res, validation, options) {
    const returnUrl = encodeURIComponent(req.originalUrl);
    const ssoLoginUrl = `${this.ssoPortalUrl}/login?return_url=${returnUrl}`;

    if (options.redirectToSSO !== false && !this.isAPIRequest(req)) {
      return res.redirect(ssoLoginUrl);
    } else {
      return res.status(401).json({ 
        message: validation.error,
        details: validation.details,
        ssoLoginUrl,
        requiresAuth: true,
        error: 'INVALID_TOKEN'
      });
    }
  }

  // Handle middleware errors
  handleMiddlewareError(req, res, error, options) {
    const returnUrl = encodeURIComponent(req.originalUrl);
    const ssoLoginUrl = `${this.ssoPortalUrl}/login?return_url=${returnUrl}`;

    if (options.redirectToSSO !== false && !this.isAPIRequest(req)) {
      return res.redirect(ssoLoginUrl);
    } else {
      return res.status(500).json({ 
        message: 'SSO authentication error',
        ssoLoginUrl,
        error: 'SSO_ERROR'
      });
    }
  }

  // Attach user information to request
  attachUserToRequest(req, validation) {
    req.ssoUser = validation.user;
    req.ssoApp = validation.app;
    req.ssoToken = validation.token;
    req.employeeId = validation.employeeId;
    
    // Add convenience properties
    req.user = validation.user; // For compatibility
    req.isAuthenticated = true;
  }

  // Check if request is an API request
  isAPIRequest(req) {
    return req.xhr || 
           req.headers.accept?.includes('application/json') ||
           req.path.startsWith('/api/') ||
           req.headers['content-type']?.includes('application/json');
  }

  // Role-based access control middleware
  requireRole(...roles) {
    return (req, res, next) => {
      if (!req.ssoUser) {
        return res.status(401).json({ 
          message: 'SSO authentication required',
          error: 'AUTHENTICATION_REQUIRED'
        });
      }

      if (!roles.includes(req.ssoUser.role)) {
        return res.status(403).json({ 
          message: `Access denied. Required roles: ${roles.join(', ')}`,
          userRole: req.ssoUser.role,
          requiredRoles: roles,
          error: 'INSUFFICIENT_PERMISSIONS'
        });
      }

      next();
    };
  }

  // Department-based access control
  requireDepartment(...departments) {
    return (req, res, next) => {
      if (!req.ssoUser) {
        return res.status(401).json({ 
          message: 'SSO authentication required',
          error: 'AUTHENTICATION_REQUIRED'
        });
      }

      if (!req.ssoUser.department || !departments.includes(req.ssoUser.department)) {
        return res.status(403).json({ 
          message: `Access denied. Required departments: ${departments.join(', ')}`,
          userDepartment: req.ssoUser.department,
          requiredDepartments: departments,
          error: 'INSUFFICIENT_DEPARTMENT_ACCESS'
        });
      }

      next();
    };
  }

  // SSO Callback endpoint with enhanced error handling
  ssoCallback(options = {}) {
    return async (req, res, next) => {
      try {
        const token = req.query.sso_token;
        const returnUrl = req.query.return_url;

        if (!token) {
          return res.status(400).json({ 
            message: 'SSO token is required',
            ssoLoginUrl: `${this.ssoPortalUrl}/login`,
            error: 'MISSING_TOKEN'
          });
        }

        // Validate the token
        const validation = await this.validateToken(token);
        
        if (!validation.valid) {
          return res.status(401).json({ 
            message: validation.error,
            details: validation.details,
            ssoLoginUrl: `${this.ssoPortalUrl}/login`,
            error: 'INVALID_TOKEN'
          });
        }

        // Attach user info to request
        this.attachUserToRequest(req, validation);

        // Set token in cookie for web applications
        // For iframe embedding, use sameSite: 'none' (with secure: true in production)
        if (options.setCookie !== false) {
          res.cookie('sso_token', token, {
            httpOnly: true,
            secure: false,         // false for localhost, true for HTTPS in production
            sameSite: 'none',      // required for cross-origin iframe cookies
            domain: ".bylinelms.com",
            maxAge: 15 * 60 * 1000 // 15 minutes
          });
        }

        // Redirect to return URL or dashboard
        const redirectUrl = returnUrl || options.defaultRedirect || '/';
        return res.redirect(redirectUrl);

      } catch (error) {
        console.error('SSO callback error:', error);
        return res.status(500).json({ 
          message: 'SSO callback error',
          ssoLoginUrl: `${this.ssoPortalUrl}/login`,
          error: 'CALLBACK_ERROR'
        });
      }
    };
  }

  // Enhanced logout with cleanup
  ssoLogout(options = {}) {
    return (req, res, next) => {
      try {
        // Clear local session/cookies
        if (req.cookies && req.cookies.sso_token) {
          res.clearCookie('sso_token');
        }

        // Clear any local session data
        if (req.session) {
          req.session.destroy();
        }

        // Redirect to SSO portal logout
        const logoutUrl = options.logoutUrl || `${this.ssoPortalUrl}/logout`;
        const returnUrl = options.returnUrl || req.query.return_url;
        
        if (returnUrl) {
          const url = new URL(logoutUrl);
          url.searchParams.set('return_url', returnUrl);
          return res.redirect(url.toString());
        }

        return res.redirect(logoutUrl);
      } catch (error) {
        console.error('SSO logout error:', error);
        return res.redirect(`${this.ssoPortalUrl}/logout`);
      }
    };
  }

  // Get user info from SSO portal
  async getUserInfo(accessToken) {
    try {
      const response = await axios.get(`${this.ssoPortalUrl}/api/auth/userinfo`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'User-Agent': 'UniversalSSO/1.0'
        },
        timeout: 5000
      });
      
      return response.data;
    } catch (error) {
      console.error('Error fetching user info from SSO portal:', error);
      throw new Error('Unable to fetch user information');
    }
  }

  // Health check for SSO portal connectivity
  async healthCheck() {
    try {
      const response = await axios.get(`${this.ssoPortalUrl}/health`, {
        timeout: 5000,
        headers: {
          'User-Agent': 'UniversalSSO/1.0'
        }
      });
      
      return {
        status: 'healthy',
        ssoPortal: this.ssoPortalUrl,
        responseTime: response.headers['x-response-time'] || 'unknown',
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        ssoPortal: this.ssoPortalUrl,
        error: error.message,
        timestamp: new Date().toISOString()
      };
    }
  }

  // Refresh token functionality
  async refreshToken(refreshToken) {
    try {
      const response = await axios.post(`${this.ssoPortalUrl}/api/auth/refresh`, {
        refreshToken
      }, {
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'UniversalSSO/1.0'
        },
        timeout: 5000
      });

      return response.data;
    } catch (error) {
      console.error('Error refreshing token:', error);
      throw new Error('Unable to refresh token');
    }
  }

  // Middleware to check SSO portal health
  healthCheckMiddleware() {
    return async (req, res, next) => {
      try {
        const health = await this.healthCheck();
        req.ssoHealth = health;
        next();
      } catch (error) {
        req.ssoHealth = { status: 'error', error: error.message };
        next();
      }
    };
  }
}

// Factory function to create SSO instance
function createSSO(options = {}) {
  return new UniversalSSO(options);
}

// Auto-initialize with config file if available
async function createSSOWithConfig(configPath = './sso.config.json') {
  const sso = new UniversalSSO();
  try {
    await sso.initialize(configPath);
    return sso;
  } catch (error) {
    console.warn('Could not load SSO config, using environment variables:', error.message);
    return sso;
  }
}

module.exports = {
  UniversalSSO,
  createSSO,
  createSSOWithConfig
};
