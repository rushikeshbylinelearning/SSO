const jwt = require('jsonwebtoken');
const axios = require('axios');

class SSOProvider {
  constructor(options = {}) {
    this.ssoPortalUrl = options.ssoPortalUrl || process.env.SSO_PORTAL_URL || (process.env.NODE_ENV === 'production' ? 'https://sso.bylinelms.com' : 'http://localhost:5000');
    this.publicKey = null;
    this.publicKeyCache = new Map();
    this.cacheExpiry = 5 * 60 * 1000; // 5 minutes
  }

  // Get public key from SSO portal
  async getPublicKey() {
    const cacheKey = 'public-key';
    const cached = this.publicKeyCache.get(cacheKey);
    
    if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
      return cached.key;
    }

    try {
      const response = await axios.get(`${this.ssoPortalUrl}/api/auth/public-key`, {
        timeout: 5000
      });
      
      const publicKey = response.data;
      this.publicKeyCache.set(cacheKey, {
        key: publicKey,
        timestamp: Date.now()
      });
      
      return publicKey;
    } catch (error) {
      console.error('Error fetching public key from SSO portal:', error);
      throw new Error('Unable to verify SSO token');
    }
  }

  // Validate SSO token
  async validateToken(token) {
    try {
      const publicKey = await this.getPublicKey();
      
      const decoded = jwt.verify(token, publicKey, {
        algorithms: ['RS256'],
        issuer: 'sso-portal',
        audience: (aud) => {
          // Allow both general audience and specific app audience
          return aud === 'sso-apps' || typeof aud === 'string';
        }
      });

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
      return {
        valid: false,
        error: error.message
      };
    }
  }

  // Express middleware for SSO authentication
  ssoAuth(options = {}) {
    return async (req, res, next) => {
      try {
        // Try to get token from query parameter first (for SSO redirects)
        let token = req.query.sso_token;
        
        // If not in query, try Authorization header
        if (!token && req.headers.authorization) {
          token = req.headers.authorization.replace('Bearer ', '');
        }

        // If no token found, redirect to SSO login
        if (!token) {
          if (options.redirectToSSO !== false) {
            const returnUrl = encodeURIComponent(req.originalUrl);
            const ssoLoginUrl = `${this.ssoPortalUrl}/login?return_url=${returnUrl}`;
            return res.redirect(ssoLoginUrl);
          } else {
            return res.status(401).json({ 
              message: 'SSO token required',
              ssoLoginUrl: `${this.ssoPortalUrl}/login?return_url=${encodeURIComponent(req.originalUrl)}`
            });
          }
        }

        // Validate the token
        const validation = await this.validateToken(token);
        
        if (!validation.valid) {
          if (options.redirectToSSO !== false) {
            const returnUrl = encodeURIComponent(req.originalUrl);
            const ssoLoginUrl = `${this.ssoPortalUrl}/login?return_url=${returnUrl}`;
            return res.redirect(ssoLoginUrl);
          } else {
            return res.status(401).json({ 
              message: 'Invalid SSO token',
              error: validation.error,
              ssoLoginUrl: `${this.ssoPortalUrl}/login?return_url=${encodeURIComponent(req.originalUrl)}`
            });
          }
        }

        // Attach user info to request
        req.ssoUser = validation.user;
        req.ssoApp = validation.app;
        req.ssoToken = validation.token;
        req.employeeId = validation.employeeId;

        next();
      } catch (error) {
        console.error('SSO middleware error:', error);
        
        if (options.redirectToSSO !== false) {
          const returnUrl = encodeURIComponent(req.originalUrl);
          const ssoLoginUrl = `${this.ssoPortalUrl}/login?return_url=${returnUrl}`;
          return res.redirect(ssoLoginUrl);
        } else {
          res.status(500).json({ 
            message: 'SSO authentication error',
            ssoLoginUrl: `${this.ssoPortalUrl}/login?return_url=${encodeURIComponent(req.originalUrl)}`
          });
        }
      }
    };
  }

  // Middleware to require specific roles
  requireRole(...roles) {
    return (req, res, next) => {
      if (!req.ssoUser) {
        return res.status(401).json({ message: 'SSO authentication required' });
      }

      if (!roles.includes(req.ssoUser.role)) {
        return res.status(403).json({ 
          message: `Access denied. Required roles: ${roles.join(', ')}` 
        });
      }

      next();
    };
  }

  // Get user info from SSO portal
  async getUserInfo(accessToken) {
    try {
      const response = await axios.get(`${this.ssoPortalUrl}/api/auth/userinfo`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`
        },
        timeout: 5000
      });
      
      return response.data;
    } catch (error) {
      console.error('Error fetching user info from SSO portal:', error);
      throw new Error('Unable to fetch user information');
    }
  }

  // SSO Callback endpoint
  ssoCallback(options = {}) {
    return async (req, res, next) => {
      try {
        const token = req.query.sso_token;
        const returnUrl = req.query.return_url;

        if (!token) {
          return res.status(400).json({ 
            message: 'SSO token is required',
            ssoLoginUrl: `${this.ssoPortalUrl}/login`
          });
        }

        // Validate the token
        const validation = await this.validateToken(token);
        
        if (!validation.valid) {
          return res.status(401).json({ 
            message: 'Invalid SSO token',
            error: validation.error,
            ssoLoginUrl: `${this.ssoPortalUrl}/login`
          });
        }

        // Attach user info to request
        req.ssoUser = validation.user;
        req.ssoApp = validation.app;
        req.ssoToken = validation.token;
        req.employeeId = validation.employeeId;

        // If this is a callback, redirect to the return URL or dashboard
        if (returnUrl) {
          return res.redirect(returnUrl);
        } else {
          return res.redirect('/');
        }
      } catch (error) {
        console.error('SSO callback error:', error);
        res.status(500).json({ 
          message: 'SSO callback error',
          ssoLoginUrl: `${this.ssoPortalUrl}/login`
        });
      }
    };
  }

  // Logout and redirect to SSO portal
  ssoLogout(req, res, next) {
    const logoutUrl = `${this.ssoPortalUrl}/logout`;
    res.redirect(logoutUrl);
  }
}

// Create default instance
const ssoProvider = new SSOProvider();

module.exports = {
  SSOProvider,
  ssoProvider
};
