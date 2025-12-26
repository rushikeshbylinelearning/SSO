const { SSOProvider } = require('@sso/middleware');

class SSOErrorHandler {
  constructor(ssoProvider) {
    this.ssoProvider = ssoProvider;
  }

  // Handle SSO authentication errors
  handleAuthError(error, req, res, next) {
    console.error('SSO Authentication Error:', error);

    if (error.name === 'JsonWebTokenError') {
      return this.redirectToSSO(req, res, 'Invalid authentication token');
    }

    if (error.name === 'TokenExpiredError') {
      return this.redirectToSSO(req, res, 'Authentication token has expired');
    }

    if (error.message === 'Unable to verify SSO token') {
      return this.redirectToSSO(req, res, 'Unable to verify authentication');
    }

    // Default error handling
    return this.redirectToSSO(req, res, 'Authentication failed');
  }

  // Redirect to SSO portal with error message
  redirectToSSO(req, res, message) {
    const returnUrl = encodeURIComponent(req.originalUrl);
    const ssoLoginUrl = this.ssoProvider.ssoPortalUrl + '/login?return_url=' + returnUrl + '&error=' + encodeURIComponent(message);
    
    if (req.xhr || req.headers.accept?.includes('application/json')) {
      return res.status(401).json({
        message,
        ssoLoginUrl,
        requiresAuth: true
      });
    }

    return res.redirect(ssoLoginUrl);
  }

  // Handle API errors consistently
  handleAPIError(error, req, res, next) {
    console.error('API Error:', error);

    const errorResponse = {
      message: error.message || 'Internal Server Error',
      timestamp: new Date().toISOString(),
      path: req.path
    };

    if (process.env.NODE_ENV === 'development') {
      errorResponse.stack = error.stack;
    }

    res.status(error.status || 500).json(errorResponse);
  }

  // Middleware to catch all errors
  errorMiddleware() {
    return (error, req, res, next) => {
      if (error.name === 'JsonWebTokenError' || 
          error.name === 'TokenExpiredError' ||
          error.message?.includes('SSO')) {
        return this.handleAuthError(error, req, res, next);
      }

      return this.handleAPIError(error, req, res, next);
    };
  }
}

module.exports = SSOErrorHandler;