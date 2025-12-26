const AuditLog = require('../models/AuditLog');

/**
 * Creates an audit logging middleware
 * @param {string} action - The action being performed (e.g., 'USER_LOGIN', 'CREATE_APP')
 * @param {string} targetType - The type of target (e.g., 'user', 'app', 'system')
 * @param {function} getTargetId - Function to extract target ID from request
 * @param {function} getDetails - Function to extract additional details from request
 * @returns {function} Express middleware function
 */
const createAuditMiddleware = (action, targetType, getTargetId = null, getDetails = null) => {
  return async (req, res, next) => {
    const startTime = Date.now();
    
    // Store original methods
    const originalSend = res.send;
    const originalJson = res.json;
    
    let responseSent = false;
    let success = true;
    let errorMessage = null;
    
    // Override res.send and res.json to capture response status
    const captureResponse = (method) => {
      return function(...args) {
        if (!responseSent) {
          responseSent = true;
          success = res.statusCode < 400; // 2xx and 3xx are considered success
        }
        return method.apply(this, args);
      };
    };
    
    res.send = captureResponse(originalSend);
    res.json = captureResponse(originalJson);
    
    // Handle errors
    const originalNext = next;
    next = function(err) {
      if (err && !responseSent) {
        success = false;
        errorMessage = err.message;
      }
      return originalNext.apply(this, arguments);
    };
    
    // Continue with the request
    await originalNext();
    
    // Create audit log after response is sent
    setImmediate(async () => {
      try {
        // Only log if user is authenticated
        if (!req.user || !req.user.id) {
          return;
        }
        
        // Extract target ID
        let targetId = 'unknown';
        if (getTargetId) {
          targetId = getTargetId(req, res);
        } else if (req.params.id) {
          targetId = req.params.id;
        } else if (req.body && req.body.id) {
          targetId = req.body.id;
        } else if (req.query && req.query.id) {
          targetId = req.query.id;
        }
        
        // Extract additional details
        let details = {};
        if (getDetails) {
          details = getDetails(req, res) || {};
        }
        
        // Add performance metrics
        details.responseTime = Date.now() - startTime;
        details.statusCode = res.statusCode;
        details.method = req.method;
        details.path = req.path;
        
        // Add request body for certain actions (be careful with sensitive data)
        if (shouldLogRequestBody(action)) {
          details.requestBody = sanitizeRequestBody(req.body);
        }
        
        // Create audit log entry
        await AuditLog.createLog({
          userId: req.user.id,
          action,
          target: {
            type: targetType,
            id: targetId
          },
          details,
          ipAddress: req.ip || req.connection.remoteAddress || 'unknown',
          userAgent: req.get('User-Agent'),
          sessionId: req.sessionID,
          success,
          errorMessage
        });
      } catch (error) {
        console.error('Error creating audit log:', error);
        // Don't throw error to avoid breaking the main flow
      }
    });
  };
};

/**
 * Helper function to determine if request body should be logged
 * @param {string} action - The action being performed
 * @returns {boolean} Whether to log request body
 */
const shouldLogRequestBody = (action) => {
  const sensitiveActions = [
    'USER_LOGIN',
    'PASSWORD_CHANGE',
    'SSO_LOGIN',
    'TOKEN_REFRESH'
  ];
  
  return !sensitiveActions.includes(action);
};

/**
 * Helper function to sanitize request body for logging
 * @param {object} body - Request body object
 * @returns {object} Sanitized body object
 */
const sanitizeRequestBody = (body) => {
  if (!body || typeof body !== 'object') {
    return body;
  }
  
  const sanitized = { ...body };
  const sensitiveFields = ['password', 'passwordHash', 'token', 'secret', 'key'];
  
  sensitiveFields.forEach(field => {
    if (sanitized[field]) {
      sanitized[field] = '[REDACTED]';
    }
  });
  
  return sanitized;
};

/**
 * Predefined audit middleware for common actions
 */
const auditMiddleware = {
  // User actions
  userLogin: createAuditMiddleware('USER_LOGIN', 'auth', 
    (req) => req.body?.email || 'unknown',
    (req) => ({ email: req.body?.email, role: req.user?.role })
  ),
  
  userLogout: createAuditMiddleware('USER_LOGOUT', 'auth',
    (req) => req.user?.id || 'unknown'
  ),
  
  userRegister: createAuditMiddleware('USER_REGISTER', 'user',
    (req) => req.body?.email || 'unknown',
    (req) => ({ email: req.body?.email, role: req.body?.role })
  ),
  
  userUpdate: createAuditMiddleware('USER_UPDATE', 'user',
    (req) => req.params?.id || req.body?.id || 'unknown'
  ),
  
  userDelete: createAuditMiddleware('USER_DELETE', 'user',
    (req) => req.params?.id || 'unknown'
  ),
  
  userActivate: createAuditMiddleware('USER_ACTIVATE', 'user',
    (req) => req.params?.id || 'unknown'
  ),
  
  userDeactivate: createAuditMiddleware('USER_DEACTIVATE', 'user',
    (req) => req.params?.id || 'unknown'
  ),
  
  passwordChange: createAuditMiddleware('PASSWORD_CHANGE', 'user',
    (req) => req.user?.id || 'unknown'
  ),
  
  profileUpdate: createAuditMiddleware('PROFILE_UPDATE', 'user',
    (req) => req.user?.id || 'unknown'
  ),
  
  // App actions
  createApp: createAuditMiddleware('CREATE_APP', 'app',
    (req) => req.body?.name || 'unknown',
    (req) => ({ appName: req.body?.name, category: req.body?.category })
  ),
  
  updateApp: createAuditMiddleware('UPDATE_APP', 'app',
    (req) => req.params?.id || 'unknown',
    (req) => ({ appName: req.body?.name })
  ),
  
  deleteApp: createAuditMiddleware('DELETE_APP', 'app',
    (req) => req.params?.id || 'unknown'
  ),
  
  appActivate: createAuditMiddleware('APP_ACTIVATE', 'app',
    (req) => req.params?.id || 'unknown'
  ),
  
  appDeactivate: createAuditMiddleware('APP_DEACTIVATE', 'app',
    (req) => req.params?.id || 'unknown'
  ),
  
  // SSO actions
  ssoLogin: createAuditMiddleware('SSO_LOGIN', 'auth',
    (req) => req.user?.id || 'unknown',
    (req) => ({ appId: req.body?.appId, returnUrl: req.query?.return_url })
  ),
  
  ssoLogout: createAuditMiddleware('SSO_LOGOUT', 'auth',
    (req) => req.user?.id || 'unknown'
  ),
  
  tokenRefresh: createAuditMiddleware('TOKEN_REFRESH', 'auth',
    (req) => req.user?.id || 'unknown'
  ),
  
  tokenValidate: createAuditMiddleware('TOKEN_VALIDATE', 'auth',
    (req) => req.user?.id || 'unknown'
  ),
  
  // Notification actions
  notificationCreate: createAuditMiddleware('NOTIFICATION_CREATE', 'notification',
    (req) => req.body?.title || 'unknown',
    (req) => ({ 
      title: req.body?.title, 
      type: req.body?.type, 
      appId: req.app?.id,
      appName: req.app?.name 
    })
  ),
  
  notificationRead: createAuditMiddleware('NOTIFICATION_READ', 'notification',
    (req) => req.params?.id || 'unknown'
  ),
  
  notificationDelete: createAuditMiddleware('NOTIFICATION_DELETE', 'notification',
    (req) => req.params?.id || 'unknown'
  ),
  
  // Admin actions
  adminAction: createAuditMiddleware('ADMIN_ACTION', 'system',
    (req) => req.params?.id || req.body?.id || 'system',
    (req) => ({ action: req.body?.action, target: req.body?.target })
  )
};

module.exports = {
  createAuditMiddleware,
  auditMiddleware,
  AuditLog
};

