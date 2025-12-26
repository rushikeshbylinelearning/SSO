# Universal SSO Middleware Package

A comprehensive Single Sign-On (SSO) middleware package that provides automatic authentication integration for applications in the SSO ecosystem.

## Features

- ✅ **Automatic SSO Integration** - Zero-configuration SSO setup
- ✅ **JWT Token Validation** - Secure token verification with RS256
- ✅ **Universal Middleware** - Works with any Express.js application
- ✅ **Error Handling** - Comprehensive error handling and user-friendly error pages
- ✅ **Role-Based Access Control** - Built-in role and department-based permissions
- ✅ **Token Refresh** - Automatic token refresh capabilities
- ✅ **Health Monitoring** - SSO portal connectivity monitoring
- ✅ **CORS Support** - Proper CORS configuration for web applications

## Quick Start

### 1. Installation

```bash
npm install @sso/middleware
```

### 2. Basic Setup

```javascript
const express = require('express');
const { createSSOWithConfig } = require('@sso/middleware');

const app = express();

// Auto-initialize with config file
const { sso, errorHandler } = await createSSOWithConfig('./sso.config.json');

// Apply SSO authentication to protected routes
app.use('/api', sso.ssoAuth());

// Apply error handling
app.use(errorHandler.errorMiddleware());

app.listen(3000, () => {
  console.log('App running with SSO integration');
});
```

### 3. Manual Setup

```javascript
const express = require('express');
const { createSSO } = require('@sso/middleware');

const app = express();

// Create SSO instance
const sso = createSSO({
  ssoPortalUrl: 'http://localhost:5000',
  clientId: 'your-client-id',
  clientSecret: 'your-client-secret'
});

// Initialize
await sso.initialize();

// Apply middleware
app.use('/api', sso.ssoAuth());
```

## Configuration

### SSO Configuration File (sso.config.json)

```json
{
  "app": {
    "id": "app_id",
    "name": "My Application",
    "url": "http://localhost:3000",
    "description": "My SSO integrated app"
  },
  "sso": {
    "portalUrl": "http://localhost:5000",
    "clientId": "app_client_id",
    "clientSecret": "app_client_secret",
    "callbackUrl": "http://localhost:3000/sso/callback",
    "redirectUrl": "http://localhost:3000",
    "logoutUrl": "http://localhost:5000/logout",
    "enabled": true
  },
  "security": {
    "tokenValidation": {
      "algorithm": "RS256",
      "issuer": "sso-portal",
      "audience": "app_id"
    },
    "cors": {
      "origin": "http://localhost:5000",
      "credentials": true
    }
  }
}
```

## API Reference

### UniversalSSO Class

#### Constructor Options

```javascript
const sso = new UniversalSSO({
  ssoPortalUrl: 'http://localhost:5000',  // SSO portal URL
  clientId: 'your-client-id',             // App client ID
  clientSecret: 'your-client-secret'      // App client secret
});
```

#### Methods

##### `initialize(configPath?)`
Initialize the SSO provider with configuration.

```javascript
await sso.initialize('./sso.config.json');
```

##### `ssoAuth(options?)`
Create SSO authentication middleware.

```javascript
app.use('/api', sso.ssoAuth({
  redirectToSSO: true  // Default: true
}));
```

##### `ssoCallback(options?)`
Create SSO callback endpoint.

```javascript
app.get('/sso/callback', sso.ssoCallback({
  setCookie: true,           // Default: true
  defaultRedirect: '/'       // Default: '/'
}));
```

##### `requireRole(...roles)`
Create role-based access control middleware.

```javascript
app.get('/admin', sso.requireRole('admin'));
app.get('/employee', sso.requireRole('employee', 'admin'));
```

##### `requireDepartment(...departments)`
Create department-based access control middleware.

```javascript
app.get('/hr', sso.requireDepartment('HR'));
app.get('/engineering', sso.requireDepartment('Engineering', 'IT'));
```

##### `ssoLogout(options?)`
Create logout endpoint.

```javascript
app.get('/logout', sso.ssoLogout({
  logoutUrl: 'http://localhost:5000/logout',
  returnUrl: '/'
}));
```

##### `healthCheck()`
Check SSO portal connectivity.

```javascript
const health = await sso.healthCheck();
console.log(health.status); // 'healthy' or 'unhealthy'
```

##### `refreshToken(refreshToken)`
Refresh an expired token.

```javascript
const newTokens = await sso.refreshToken(refreshToken);
```

## Request Object Extensions

After successful SSO authentication, the following properties are added to the request object:

```javascript
app.get('/api/dashboard', (req, res) => {
  // User information
  console.log(req.ssoUser);     // Full user object
  console.log(req.employeeId);  // Employee ID
  console.log(req.user);        // Alias for req.ssoUser
  
  // App information
  console.log(req.ssoApp);      // App object from token
  
  // Token information
  console.log(req.ssoToken);    // Token payload
  
  // Authentication status
  console.log(req.isAuthenticated); // true
});
```

### User Object Structure

```javascript
req.ssoUser = {
  id: "user_id",
  employeeId: "EMP001",
  email: "user@company.com",
  name: "John Doe",
  role: "employee",
  department: "Engineering",
  position: "Developer"
};
```

## Error Handling

### Automatic Error Handling

The middleware automatically handles common SSO errors:

- **Invalid Token** - Redirects to SSO login
- **Expired Token** - Redirects to SSO login
- **SSO Portal Unavailable** - Returns 503 with retry information
- **Authentication Required** - Redirects to SSO login

### Custom Error Handling

```javascript
const { createSSOErrorHandler } = require('@sso/middleware');

const errorHandler = createSSOErrorHandler(sso);

// Apply error middleware
app.use(errorHandler.errorMiddleware());

// Handle 404 errors
app.use(errorHandler.notFoundMiddleware());

// Handle CORS errors
app.use(errorHandler.corsErrorMiddleware());
```

### Error Response Format

```javascript
{
  "message": "Authentication token has expired",
  "error": "TOKEN_EXPIRED",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "path": "/api/dashboard",
  "method": "GET",
  "ssoLoginUrl": "http://localhost:5000/login?return_url=...",
  "help": "Please login through the SSO portal to access this resource"
}
```

## Frontend Integration

### HTML Template

The generated HTML template includes automatic SSO integration:

```html
<!DOCTYPE html>
<html>
<head>
    <title>My App</title>
</head>
<body>
    <div id="loading">Loading...</div>
    <div id="content" style="display: none;">
        <h1>Welcome, <span id="userName"></span>!</h1>
        <p>Employee ID: <span id="employeeId"></span></p>
        <a href="/api/logout">Logout</a>
    </div>
    <div id="error" style="display: none;">
        <h3>Authentication Error</h3>
        <a href="http://localhost:5000/login">Login Again</a>
    </div>
    
    <script>
        // Automatic SSO integration script
        // Handles token validation, user display, and error handling
    </script>
</body>
</html>
```

### JavaScript API

```javascript
// Check authentication status
fetch('/api/dashboard')
  .then(response => {
    if (response.status === 401) {
      // Redirect to SSO login
      window.location.href = response.json().ssoLoginUrl;
    }
    return response.json();
  })
  .then(data => {
    console.log('User:', data.user);
    console.log('App:', data.app);
  });
```

## Security Features

### Token Security
- JWT tokens signed with RS256 algorithm
- Short-lived access tokens (15 minutes)
- Automatic token refresh
- Secure token storage in HttpOnly cookies

### CORS Protection
- Configurable origin restrictions
- Credential support for authenticated requests
- Preflight request handling

### Error Security
- No sensitive information in error messages
- Rate limiting support
- IP-based error logging

## Environment Variables

```env
# SSO Portal Configuration
SSO_PORTAL_URL=http://localhost:5000

# Application Configuration
PORT=3000
NODE_ENV=development

# Optional: Override config file path
SSO_CONFIG_PATH=./sso.config.json
```

## Troubleshooting

### Common Issues

1. **"SSO not initialized" Error**
   ```javascript
   // Make sure to call initialize()
   await sso.initialize();
   ```

2. **"Unable to verify SSO token" Error**
   - Check SSO portal connectivity
   - Verify public key endpoint is accessible
   - Check network connectivity

3. **CORS Errors**
   - Ensure SSO portal URL is in CORS origins
   - Check credentials setting
   - Verify preflight requests

4. **Token Validation Failures**
   - Check token expiration
   - Verify issuer and audience claims
   - Ensure proper algorithm (RS256)

### Debug Mode

Enable debug logging:

```env
NODE_ENV=development
DEBUG=sso:*
```

### Health Check

Monitor SSO portal connectivity:

```javascript
const health = await sso.healthCheck();
if (health.status === 'unhealthy') {
  console.error('SSO portal is down:', health.error);
}
```

## Migration Guide

### From Legacy SSO Provider

```javascript
// Old way
const { SSOProvider } = require('@sso/middleware');
const ssoProvider = new SSOProvider({ ssoPortalUrl: '...' });

// New way
const { createSSO } = require('@sso/middleware');
const sso = createSSO({ ssoPortalUrl: '...' });
await sso.initialize();
```

### API Changes

- `ssoProvider.ssoAuth()` → `sso.ssoAuth()`
- `ssoProvider.ssoCallback()` → `sso.ssoCallback()`
- `ssoProvider.ssoLogout` → `sso.ssoLogout()`

## License

MIT License - see LICENSE file for details.

## Support

For support and questions:
- Create an issue in the repository
- Check the troubleshooting section
- Review the SSO portal documentation
