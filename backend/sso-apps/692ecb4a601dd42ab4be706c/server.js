const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const jwt = require('jsonwebtoken');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;

// Environment variables
const SSO_PORTAL_URL = process.env.SSO_PORTAL_URL || 'https://sso.bylinelms.com';
const APP_PUBLIC_URL = process.env.APP_PUBLIC_URL || 'https://itmanagement.bylinelms.com';

// SSO Token validation function
async function validateSSOToken(token) {
  try {
    // Get public key from SSO portal
    const response = await axios.get(`${SSO_PORTAL_URL}/api/auth/public-key`, {
      timeout: 5000
    });
    
    const publicKey = response.data;
    const decoded = jwt.verify(token, publicKey, {
      algorithms: ['RS256'],
      issuer: 'sso-portal',
      audience: 'sso-apps' // Use consistent audience for all SSO tokens
    });

    return {
      valid: true,
      user: decoded.user,
      app: decoded.app,
      employeeId: decoded.employeeId
    };
  } catch (error) {
    console.error('SSO token validation error:', error);
    return {
      valid: false,
      error: error.message
    };
  }
}

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
}));

app.use(cors({
  origin: SSO_PORTAL_URL,
  credentials: true
}));

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// SSO Callback endpoint
app.get('/auth/callback', async (req, res) => {
  try {
    const { sso_token, return_url } = req.query;
    
    if (!sso_token) {
      return res.status(400).json({ 
        message: 'SSO token is required',
        ssoLoginUrl: `${SSO_PORTAL_URL}/login`
      });
    }

    // Validate the token
    const validation = await validateSSOToken(sso_token);
    
    if (!validation.valid) {
      return res.status(401).json({ 
        message: 'Invalid SSO token',
        error: validation.error,
        ssoLoginUrl: `${SSO_PORTAL_URL}/login`
      });
    }

    // Set token in cookie for web applications
    res.cookie('sso_token', sso_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 15 * 60 * 1000 // 15 minutes
    });

    // Redirect to return URL or dashboard
    const redirectUrl = return_url || '/';
    return res.redirect(redirectUrl);

  } catch (error) {
    console.error('SSO callback error:', error);
    res.status(500).json({ 
      message: 'SSO callback error',
      ssoLoginUrl: `${SSO_PORTAL_URL}/login`
    });
  }
});

// SSO Authentication middleware
const ssoAuth = async (req, res, next) => {
  try {
    // Try to get token from multiple sources
    let token = req.headers.authorization?.replace('Bearer ', '') || 
                req.query.sso_token || 
                req.cookies.sso_token;

    if (!token) {
      const returnUrl = encodeURIComponent(req.originalUrl);
      const ssoLoginUrl = `${SSO_PORTAL_URL}/login?return_url=${returnUrl}`;
      
      if (req.xhr || req.headers.accept?.includes('application/json')) {
        return res.status(401).json({ 
          message: 'SSO token required',
          ssoLoginUrl,
          requiresAuth: true
        });
      }
      
      return res.redirect(ssoLoginUrl);
    }

    // Validate the token
    const validation = await validateSSOToken(token);
    
    if (!validation.valid) {
      const returnUrl = encodeURIComponent(req.originalUrl);
      const ssoLoginUrl = `${SSO_PORTAL_URL}/login?return_url=${returnUrl}`;
      
      if (req.xhr || req.headers.accept?.includes('application/json')) {
        return res.status(401).json({ 
          message: 'Invalid SSO token',
          error: validation.error,
          ssoLoginUrl,
          requiresAuth: true
        });
      }
      
      return res.redirect(ssoLoginUrl);
    }

    // Attach user info to request
    req.ssoUser = validation.user;
    req.ssoApp = validation.app;
    req.employeeId = validation.employeeId;
    req.user = validation.user; // For compatibility

    next();
  } catch (error) {
    console.error('SSO middleware error:', error);
    res.status(500).json({ 
      message: 'SSO authentication error'
    });
  }
};

// Apply SSO authentication to protected routes
app.use('/api', ssoAuth);

// Routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Example protected route
app.get('/api/dashboard', (req, res) => {
  res.json({
    message: 'Welcome to IT_Management',
    user: req.ssoUser,
    app: req.ssoApp,
    data: {
      // Add your app-specific data here
      timestamp: new Date().toISOString()
    }
  });
});

// Logout endpoint
app.get('/api/logout', (req, res) => {
  // Clear local session/cookies
  res.clearCookie('sso_token');
  
  // Redirect to SSO portal logout
  const logoutUrl = `${SSO_PORTAL_URL}/logout`;
  res.redirect(logoutUrl);
});

// SLO Logout endpoint (for Single Log-Out)
app.get('/auth/logout', (req, res) => {
  // Clear local session/cookies
  res.clearCookie('sso_token');
  
  // Respond with 204 No Content for iframe-based SLO
  res.status(204).end();
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Application error:', error);
  
  const errorResponse = {
    message: error.message || 'Internal Server Error',
    timestamp: new Date().toISOString(),
    path: req.path
  };

  if (process.env.NODE_ENV === 'development') {
    errorResponse.stack = error.stack;
  }

  res.status(error.status || 500).json(errorResponse);
});

app.listen(PORT, () => {
  console.log('🚀 IT_Management running on port ' + PORT);
  console.log('🔗 SSO Portal: ' + SSO_PORTAL_URL);
  console.log('🌐 Access at: ' + APP_PUBLIC_URL);
});
