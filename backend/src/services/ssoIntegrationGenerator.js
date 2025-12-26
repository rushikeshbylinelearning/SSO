const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');

class SSOIntegrationGenerator {
  constructor(options = {}) {
    this.ssoPortalUrl = options.ssoPortalUrl || process.env.SSO_PORTAL_URL || 'http://localhost:5000';
    this.appsDirectory = options.appsDirectory || path.join(process.cwd(), 'sso-apps');
    this.templatesDirectory = options.templatesDirectory || path.join(__dirname, '..', 'templates');
  }

  // Generate unique client credentials for the app
  generateClientCredentials(appId) {
    const clientId = `app_${appId}_${crypto.randomBytes(8).toString('hex')}`;
    const clientSecret = crypto.randomBytes(32).toString('hex');
    return { clientId, clientSecret };
  }

  // Generate app-specific configuration
  async generateAppConfig(app) {
    const { clientId, clientSecret } = this.generateClientCredentials(app._id);
    
    const config = {
      app: {
        id: app._id.toString(),
        name: app.name,
        url: app.appUrl,
        description: app.description,
        category: app.category
      },
      sso: {
        portalUrl: this.ssoPortalUrl,
        clientId,
        clientSecret,
        callbackUrl: app.ssoCallbackUrl || `${app.appUrl}/sso/callback`,
        redirectUrl: app.ssoRedirectUrl || app.appUrl,
        logoutUrl: app.ssoLogoutUrl || `${app.appUrl}/auth/logout`,
        enabled: app.ssoEnabled
      },
      security: {
        tokenValidation: {
          algorithm: 'RS256',
          issuer: 'sso-portal',
          audience: 'sso-apps' // Use consistent audience for all SSO tokens
        },
        cors: {
          origin: this.ssoPortalUrl,
          credentials: true
        }
      },
      metadata: app.metadata || {},
      generatedAt: new Date().toISOString(),
      version: '1.0.0'
    };

    return config;
  }

  // Generate server.js template for the app
  generateServerTemplate(config) {
    return `const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const jwt = require('jsonwebtoken');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;

// Environment variables
const SSO_PORTAL_URL = process.env.SSO_PORTAL_URL || '${config.sso.portalUrl}';
const APP_PUBLIC_URL = process.env.APP_PUBLIC_URL || '${config.app.url}';

// SSO Token validation function
async function validateSSOToken(token) {
  try {
    // Get public key from SSO portal
    const response = await axios.get(\`\${SSO_PORTAL_URL}/api/auth/public-key\`, {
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
        ssoLoginUrl: \`\${SSO_PORTAL_URL}/login\`
      });
    }

    // Validate the token
    const validation = await validateSSOToken(sso_token);
    
    if (!validation.valid) {
      return res.status(401).json({ 
        message: 'Invalid SSO token',
        error: validation.error,
        ssoLoginUrl: \`\${SSO_PORTAL_URL}/login\`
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
      ssoLoginUrl: \`\${SSO_PORTAL_URL}/login\`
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
      const ssoLoginUrl = \`\${SSO_PORTAL_URL}/login?return_url=\${returnUrl}\`;
      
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
      const ssoLoginUrl = \`\${SSO_PORTAL_URL}/login?return_url=\${returnUrl}\`;
      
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
    message: 'Welcome to ${config.app.name}',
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
  const logoutUrl = \`\${SSO_PORTAL_URL}/logout\`;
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
  console.log('🚀 ${config.app.name} running on port ' + PORT);
  console.log('🔗 SSO Portal: ' + SSO_PORTAL_URL);
  console.log('🌐 Access at: ' + APP_PUBLIC_URL);
});
`;
  }

  // Generate package.json template
  generatePackageJsonTemplate(config) {
    return {
      name: config.app.name.toLowerCase().replace(/\s+/g, '-'),
      version: '1.0.0',
      description: config.app.description || `${config.app.name} - SSO Integrated Application`,
      main: 'server.js',
      scripts: {
        start: 'node server.js',
        dev: 'nodemon server.js',
        test: 'echo "Error: no test specified" && exit 1'
      },
      dependencies: {
        express: '^4.18.2',
        cors: '^2.8.5',
        helmet: '^7.1.0',
        jsonwebtoken: '^9.0.2',
        axios: '^1.6.0',
        'cookie-parser': '^1.4.6'
      },
      devDependencies: {
        nodemon: '^3.0.2'
      },
      keywords: ['sso', 'authentication', config.app.category],
      author: 'SSO Portal',
      license: 'MIT'
    };
  }

  // Generate frontend integration template
  generateFrontendTemplate(config) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${config.app.name}</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            margin: 0;
            padding: 20px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
        }
        .container {
            max-width: 1200px;
            margin: 0 auto;
            background: white;
            border-radius: 10px;
            box-shadow: 0 10px 30px rgba(0,0,0,0.1);
            overflow: hidden;
        }
        .header {
            background: #2c3e50;
            color: white;
            padding: 20px;
            text-align: center;
        }
        .content {
            padding: 30px;
        }
        .user-info {
            background: #f8f9fa;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 20px;
        }
        .btn {
            background: #3498db;
            color: white;
            padding: 10px 20px;
            border: none;
            border-radius: 5px;
            cursor: pointer;
            text-decoration: none;
            display: inline-block;
            margin: 5px;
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
        .loading {
            text-align: center;
            padding: 40px;
        }
        .error {
            background: #f8d7da;
            color: #721c24;
            padding: 15px;
            border-radius: 5px;
            margin: 20px 0;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>` + config.app.name + `</h1>
            <p>` + (config.app.description || 'SSO Integrated Application') + `</p>
        </div>
        <div class="content">
            <div id="loading" class="loading">
                <h3>Loading...</h3>
                <p>Please wait while we authenticate you.</p>
            </div>
            <div id="content" style="display: none;">
                <div class="user-info">
                    <h3>Welcome, <span id="userName"></span>!</h3>
                    <p><strong>Employee ID:</strong> <span id="employeeId"></span></p>
                    <p><strong>Email:</strong> <span id="userEmail"></span></p>
                    <p><strong>Role:</strong> <span id="userRole"></span></p>
                    <p><strong>Department:</strong> <span id="userDepartment"></span></p>
                </div>
                <div id="appData">
                    <!-- App-specific content will be loaded here -->
                </div>
                <div style="text-align: center; margin-top: 30px;">
                    <a href="/api/dashboard" class="btn">Dashboard</a>
                    <a href="/api/logout" class="btn btn-danger">Logout</a>
                </div>
            </div>
            <div id="error" style="display: none;" class="error">
                <h3>Authentication Error</h3>
                <p id="errorMessage"></p>
                <a href="` + config.sso.portalUrl + `/login" class="btn">Login Again</a>
            </div>
        </div>
    </div>

    <script>
        // SSO Integration Script
        class SSOIntegration {
            constructor() {
                this.ssoPortalUrl = '${config.sso.portalUrl}';
                this.init();
            }

            async init() {
                try {
                    // Check if we have SSO token in URL
                    const urlParams = new URLSearchParams(window.location.search);
                    const ssoToken = urlParams.get('sso_token');
                    
                    if (ssoToken) {
                        // Store token and redirect to clean URL
                        localStorage.setItem('sso_token', ssoToken);
                        const returnUrl = urlParams.get('return_url') || '/';
                        window.location.href = returnUrl;
                        return;
                    }

                    // Check for stored token
                    const token = localStorage.getItem('sso_token');
                    if (!token) {
                        this.redirectToSSO();
                        return;
                    }

                    // Validate token and load user data
                    await this.loadUserData(token);
                } catch (error) {
                    console.error('SSO initialization error:', error);
                    this.showError('Failed to initialize SSO authentication');
                }
            }

            async loadUserData(token) {
                try {
                    const response = await fetch('/api/dashboard', {
                        headers: {
                            'Authorization': 'Bearer ' + token
                        }
                    });

                    if (!response.ok) {
                        throw new Error('Authentication failed');
                    }

                    const data = await response.json();
                    this.displayUserInfo(data.user);
                    this.displayAppData(data.data);
                    this.showContent();
                } catch (error) {
                    console.error('Error loading user data:', error);
                    this.redirectToSSO();
                }
            }

            displayUserInfo(user) {
                document.getElementById('userName').textContent = user.name;
                document.getElementById('employeeId').textContent = user.employeeId;
                document.getElementById('userEmail').textContent = user.email;
                document.getElementById('userRole').textContent = user.role;
                document.getElementById('userDepartment').textContent = user.department || 'N/A';
            }

            displayAppData(data) {
                const appDataDiv = document.getElementById('appData');
                appDataDiv.innerHTML = 
                    '<h3>Application Data</h3>' +
                    '<p><strong>Last Updated:</strong> ' + new Date(data.timestamp).toLocaleString() + '</p>' +
                    '<!-- Add your app-specific data display here -->';
            }

            showContent() {
                document.getElementById('loading').style.display = 'none';
                document.getElementById('content').style.display = 'block';
            }

            showError(message) {
                document.getElementById('loading').style.display = 'none';
                document.getElementById('error').style.display = 'block';
                document.getElementById('errorMessage').textContent = message;
            }

            redirectToSSO() {
                const returnUrl = encodeURIComponent(window.location.href);
                window.location.href = this.ssoPortalUrl + '/login?return_url=' + returnUrl;
            }
        }

        // Initialize SSO integration when page loads
        document.addEventListener('DOMContentLoaded', () => {
            new SSOIntegration();
        });
    </script>
</body>
</html>`;
  }

  // Generate error handling template
  generateErrorHandlingTemplate() {
    return `const { SSOProvider } = require('@sso/middleware');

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

module.exports = SSOErrorHandler;`;
  }

  // Create app directory structure
  async createAppDirectory(appId) {
    const appDir = path.join(this.appsDirectory, appId);
    
    try {
      await fs.mkdir(appDir, { recursive: true });
      await fs.mkdir(path.join(appDir, 'public'), { recursive: true });
      await fs.mkdir(path.join(appDir, 'src'), { recursive: true });
      return appDir;
    } catch (error) {
      console.error('Error creating app directory:', error);
      throw error;
    }
  }

  // Generate all integration files for an app
  async generateIntegrationFiles(app) {
    try {
      console.log('🔧 Generating SSO integration files for app: ' + app.name);

      // Generate configuration
      const config = await this.generateAppConfig(app);
      
      // Create app directory
      const appDir = await this.createAppDirectory(app._id.toString());

      // Generate files
      const files = {
        'sso.config.json': JSON.stringify(config, null, 2),
        'server.js': this.generateServerTemplate(config),
        'package.json': JSON.stringify(this.generatePackageJsonTemplate(config), null, 2),
        'public/index.html': this.generateFrontendTemplate(config),
        'src/errorHandler.js': this.generateErrorHandlingTemplate(),
        'README.md': this.generateReadmeTemplate(config)
      };

      // Write files
      for (const [filePath, content] of Object.entries(files)) {
        const fullPath = path.join(appDir, filePath);
        await fs.mkdir(path.dirname(fullPath), { recursive: true });
        await fs.writeFile(fullPath, content, 'utf8');
        console.log('✅ Generated: ' + filePath);
      }

      // Update app with client credentials
      app.clientId = config.sso.clientId;
      app.clientSecret = config.sso.clientSecret;
      app.integrationGenerated = true;
      app.integrationPath = appDir;

      console.log('🎉 SSO integration files generated successfully for ' + app.name);
      return { config, appDir, files: Object.keys(files) };

    } catch (error) {
      console.error('Error generating integration files:', error);
      throw error;
    }
  }

  // Generate README template
  generateReadmeTemplate(config) {
    return `# ` + config.app.name + `

## Overview
` + (config.app.description || 'SSO Integrated Application') + `

## SSO Integration
This application is automatically integrated with the SSO Portal for authentication.

### Configuration
- **Client ID**: ` + config.sso.clientId + `
- **SSO Portal**: ` + config.sso.portalUrl + `
- **Callback URL**: ` + config.sso.callbackUrl + `

### Features
- ✅ Automatic SSO authentication
- ✅ JWT token validation
- ✅ User session management
- ✅ Automatic token refresh
- ✅ Secure logout

## Setup

1. **Install Dependencies**
   \`\`\`bash
   npm install
   \`\`\`

2. **Environment Variables**
   Create a \`.env\` file with the following variables:
   \`\`\`env
   NODE_ENV=production
   PORT=3000
   SSO_PORTAL_URL=` + config.sso.portalUrl + `
   APP_PUBLIC_URL=` + config.app.url + `
   \`\`\`

3. **Start Application**
   \`\`\`bash
   npm start
   \`\`\`

## Production Deployment

### Using PM2 (Recommended)
\`\`\`bash
npm install -g pm2
pm2 start server.js --name "${config.app.name.toLowerCase().replace(/\s+/g, '-')}"
pm2 save
pm2 startup
\`\`\`

### Using Docker
\`\`\`dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 3000
CMD ["npm", "start"]
\`\`\`

### Using Nginx Reverse Proxy
\`\`\`nginx
server {
    listen 80;
    server_name ` + config.app.url.replace(/^https?:\/\//, '') + `;
    
    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
\`\`\`

## API Endpoints

- \`GET /api/dashboard\` - Protected dashboard endpoint
- \`GET /sso/callback\` - SSO callback endpoint
- \`GET /api/logout\` - Logout endpoint

## Security

- JWT tokens are validated using RS256 algorithm
- CORS is configured for SSO portal origin
- All API routes are protected by SSO authentication
- Automatic redirect to SSO portal for unauthenticated users

## Generated Files

- \`sso.config.json\` - SSO configuration
- \`server.js\` - Express server with SSO integration
- \`package.json\` - Dependencies and scripts
- \`public/index.html\` - Frontend with SSO integration
- \`src/errorHandler.js\` - Error handling utilities

---
*This integration was automatically generated by the SSO Portal on ` + config.generatedAt + `*`;
  }

  // Clean up integration files
  async cleanupIntegrationFiles(appId) {
    try {
      const appDir = path.join(this.appsDirectory, appId);
      await fs.rm(appDir, { recursive: true, force: true });
      console.log('🗑️ Cleaned up integration files for app: ' + appId);
    } catch (error) {
      console.error('Error cleaning up integration files:', error);
      throw error;
    }
  }
}

module.exports = SSOIntegrationGenerator;
