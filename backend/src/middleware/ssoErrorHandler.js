const { SSOProvider } = require('./ssoProvider');

class SSOErrorHandler {
  constructor(ssoProvider) {
    this.ssoProvider = ssoProvider;
  }

  // Handle SSO authentication errors
  handleAuthError(error, req, res, next) {
    console.error('SSO Authentication Error:', error);

    const errorResponse = {
      timestamp: new Date().toISOString(),
      path: req.path,
      method: req.method,
      userAgent: req.get('User-Agent'),
      ip: req.ip
    };

    if (error.name === 'JsonWebTokenError') {
      errorResponse.message = 'Invalid authentication token';
      errorResponse.error = 'INVALID_TOKEN';
      errorResponse.ssoLoginUrl = this.getSSOLoginUrl(req);
      return this.sendErrorResponse(res, 401, errorResponse);
    }

    if (error.name === 'TokenExpiredError') {
      errorResponse.message = 'Authentication token has expired';
      errorResponse.error = 'TOKEN_EXPIRED';
      errorResponse.ssoLoginUrl = this.getSSOLoginUrl(req);
      return this.sendErrorResponse(res, 401, errorResponse);
    }

    if (error.message === 'Unable to verify SSO token') {
      errorResponse.message = 'Unable to verify authentication - SSO portal unavailable';
      errorResponse.error = 'SSO_UNAVAILABLE';
      errorResponse.ssoLoginUrl = this.getSSOLoginUrl(req);
      return this.sendErrorResponse(res, 503, errorResponse);
    }

    if (error.message === 'SSO token required') {
      errorResponse.message = 'Authentication required';
      errorResponse.error = 'AUTHENTICATION_REQUIRED';
      errorResponse.ssoLoginUrl = this.getSSOLoginUrl(req);
      return this.sendErrorResponse(res, 401, errorResponse);
    }

    // Default authentication error
    errorResponse.message = 'Authentication failed';
    errorResponse.error = 'AUTHENTICATION_FAILED';
    errorResponse.ssoLoginUrl = this.getSSOLoginUrl(req);
    return this.sendErrorResponse(res, 401, errorResponse);
  }

  // Handle API errors consistently
  handleAPIError(error, req, res, next) {
    console.error('API Error:', error);

    const errorResponse = {
      message: error.message || 'Internal Server Error',
      timestamp: new Date().toISOString(),
      path: req.path,
      method: req.method,
      error: 'INTERNAL_ERROR'
    };

    if (process.env.NODE_ENV === 'development') {
      errorResponse.stack = error.stack;
      errorResponse.details = error;
    }

    // Handle specific error types
    if (error.name === 'ValidationError') {
      errorResponse.message = 'Validation Error';
      errorResponse.error = 'VALIDATION_ERROR';
      errorResponse.details = Object.values(error.errors).map(e => e.message);
      return this.sendErrorResponse(res, 400, errorResponse);
    }

    if (error.name === 'CastError') {
      errorResponse.message = 'Invalid ID format';
      errorResponse.error = 'INVALID_ID';
      return this.sendErrorResponse(res, 400, errorResponse);
    }

    if (error.name === 'MongoError' && error.code === 11000) {
      errorResponse.message = 'Duplicate field value';
      errorResponse.error = 'DUPLICATE_VALUE';
      return this.sendErrorResponse(res, 400, errorResponse);
    }

    if (error.name === 'MongoNetworkError') {
      errorResponse.message = 'Database connection error';
      errorResponse.error = 'DATABASE_ERROR';
      return this.sendErrorResponse(res, 503, errorResponse);
    }

    return this.sendErrorResponse(res, error.status || 500, errorResponse);
  }

  // Handle SSO integration errors
  handleIntegrationError(error, req, res, next) {
    console.error('SSO Integration Error:', error);

    const errorResponse = {
      message: 'SSO integration error',
      timestamp: new Date().toISOString(),
      path: req.path,
      method: req.method,
      error: 'INTEGRATION_ERROR'
    };

    if (error.message.includes('config')) {
      errorResponse.message = 'SSO configuration error';
      errorResponse.error = 'CONFIG_ERROR';
      errorResponse.details = 'Invalid or missing SSO configuration';
    } else if (error.message.includes('file')) {
      errorResponse.message = 'File generation error';
      errorResponse.error = 'FILE_ERROR';
      errorResponse.details = 'Failed to generate integration files';
    } else if (error.message.includes('permission')) {
      errorResponse.message = 'Permission denied';
      errorResponse.error = 'PERMISSION_ERROR';
      errorResponse.details = 'Insufficient permissions to generate integration files';
    }

    if (process.env.NODE_ENV === 'development') {
      errorResponse.stack = error.stack;
    }

    return this.sendErrorResponse(res, 500, errorResponse);
  }

  // Send error response based on request type
  sendErrorResponse(res, statusCode, errorResponse) {
    // Add retry information for certain errors
    if (statusCode === 503 || statusCode === 429) {
      errorResponse.retryAfter = this.getRetryAfter(statusCode);
    }

    // Add help information
    if (errorResponse.error === 'AUTHENTICATION_REQUIRED' || 
        errorResponse.error === 'INVALID_TOKEN' || 
        errorResponse.error === 'TOKEN_EXPIRED') {
      errorResponse.help = 'Please login through the SSO portal to access this resource';
    }

    if (errorResponse.error === 'SSO_UNAVAILABLE') {
      errorResponse.help = 'The SSO portal is currently unavailable. Please try again later';
    }

    res.status(statusCode).json(errorResponse);
  }

  // Get SSO login URL with return URL
  getSSOLoginUrl(req) {
    const returnUrl = encodeURIComponent(req.originalUrl);
    return `${this.ssoProvider.ssoPortalUrl}/login?return_url=${returnUrl}`;
  }

  // Get retry after time based on error type
  getRetryAfter(statusCode) {
    switch (statusCode) {
      case 503:
        return 30; // 30 seconds for service unavailable
      case 429:
        return 60; // 1 minute for rate limiting
      default:
        return 5; // 5 seconds default
    }
  }

  // Middleware to catch all errors
  errorMiddleware() {
    return (error, req, res, next) => {
      // SSO-related errors
      if (error.name === 'JsonWebTokenError' || 
          error.name === 'TokenExpiredError' ||
          error.message?.includes('SSO') ||
          error.message?.includes('token')) {
        return this.handleAuthError(error, req, res, next);
      }

      // Integration-related errors
      if (error.message?.includes('integration') ||
          error.message?.includes('config') ||
          error.message?.includes('generate')) {
        return this.handleIntegrationError(error, req, res, next);
      }

      // Default API error handling
      return this.handleAPIError(error, req, res, next);
    };
  }

  // Middleware for handling 404 errors
  notFoundMiddleware() {
    return (req, res, next) => {
      const error = new Error(`Route not found: ${req.method} ${req.path}`);
      error.status = 404;
      error.error = 'ROUTE_NOT_FOUND';
      next(error);
    };
  }

  // Middleware for handling CORS errors
  corsErrorMiddleware() {
    return (error, req, res, next) => {
      if (error.message?.includes('CORS')) {
        const errorResponse = {
          message: 'CORS policy violation',
          error: 'CORS_ERROR',
          timestamp: new Date().toISOString(),
          path: req.path,
          method: req.method,
          help: 'This request is blocked by CORS policy. Please ensure the request is made from an allowed origin.'
        };

        return this.sendErrorResponse(res, 403, errorResponse);
      }

      next(error);
    };
  }

  // Create a standardized error page for web requests
  createErrorPage(error, req) {
    const isDevelopment = process.env.NODE_ENV === 'development';
    
    return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Error - SSO Portal</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            margin: 0;
            padding: 20px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .error-container {
            background: white;
            border-radius: 10px;
            box-shadow: 0 10px 30px rgba(0,0,0,0.1);
            padding: 40px;
            max-width: 600px;
            text-align: center;
        }
        .error-icon {
            font-size: 4rem;
            margin-bottom: 20px;
        }
        .error-title {
            color: #e74c3c;
            font-size: 2rem;
            margin-bottom: 10px;
        }
        .error-message {
            color: #666;
            font-size: 1.1rem;
            margin-bottom: 30px;
            line-height: 1.6;
        }
        .btn {
            background: #3498db;
            color: white;
            padding: 12px 24px;
            border: none;
            border-radius: 5px;
            cursor: pointer;
            text-decoration: none;
            display: inline-block;
            margin: 5px;
            font-size: 1rem;
        }
        .btn:hover {
            background: #2980b9;
        }
        .btn-danger {
            background: #e74c3c;
        }
        .btn-danger:hover {
            background: #c0392b;
        }
        .error-details {
            background: #f8f9fa;
            padding: 20px;
            border-radius: 5px;
            margin-top: 20px;
            text-align: left;
            font-family: monospace;
            font-size: 0.9rem;
            color: #666;
        }
    </style>
</head>
<body>
    <div class="error-container">
        <div class="error-icon">⚠️</div>
        <h1 class="error-title">Authentication Error</h1>
        <p class="error-message">${error.message || 'An error occurred while processing your request.'}</p>
        
        <div>
            <a href="${this.getSSOLoginUrl(req)}" class="btn">Login Again</a>
            <a href="/" class="btn btn-danger">Go Home</a>
        </div>
        
        ${isDevelopment ? `
        <div class="error-details">
            <strong>Error Details:</strong><br>
            Status: ${error.status || 500}<br>
            Path: ${req.path}<br>
            Method: ${req.method}<br>
            Timestamp: ${new Date().toISOString()}<br>
            ${error.stack ? `<br><strong>Stack Trace:</strong><br><pre>${error.stack}</pre>` : ''}
        </div>
        ` : ''}
    </div>
</body>
</html>`;
  }

  // Handle web requests with error page
  handleWebError(error, req, res, next) {
    if (req.xhr || req.headers.accept?.includes('application/json')) {
      return this.errorMiddleware()(error, req, res, next);
    }

    const errorPage = this.createErrorPage(error, req);
    res.status(error.status || 500).send(errorPage);
  }
}

// Factory function to create error handler
function createSSOErrorHandler(ssoProvider) {
  return new SSOErrorHandler(ssoProvider);
}

module.exports = {
  SSOErrorHandler,
  createSSOErrorHandler
};
