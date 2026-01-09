# OAuth 2.0 & OpenID Connect Usage Guide

## Quick Start

### 1. Create an OAuth Client

**Admin Endpoint:** `POST /api/oauth/clients`

```json
{
  "name": "My Application",
  "clientType": "public",
  "redirectUris": ["https://myapp.com/callback"],
  "allowedScopes": ["openid", "profile", "email"]
}
```

**Response:**
```json
{
  "success": true,
  "client": {
    "clientId": "abc123...",
    "clientSecret": "xyz789...", // Only shown once - save it!
    "name": "My Application",
    "clientType": "public",
    "redirectUris": ["https://myapp.com/callback"],
    "pkceRequired": true
  }
}
```

### 2. Authorization Request

**Endpoint:** `GET /oauth/authorize`

**For Public Clients (PKCE Required):**

```javascript
// 1. Generate code_verifier (client-side)
const codeVerifier = generateRandomString(128); // Store in session

// 2. Generate code_challenge
const codeChallenge = base64url(sha256(codeVerifier));

// 3. Redirect user to authorization endpoint
const authUrl = new URL('https://sso.bylinelms.com/oauth/authorize');
authUrl.searchParams.set('client_id', 'abc123');
authUrl.searchParams.set('redirect_uri', 'https://myapp.com/callback');
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', 'openid profile email');
authUrl.searchParams.set('state', generateRandomString(32)); // CSRF protection
authUrl.searchParams.set('nonce', generateRandomString(32)); // OIDC
authUrl.searchParams.set('code_challenge', codeChallenge);
authUrl.searchParams.set('code_challenge_method', 'S256');

window.location.href = authUrl.toString();
```

**For Confidential Clients:**

```javascript
// Same as above, but code_challenge is optional
const authUrl = new URL('https://sso.bylinelms.com/oauth/authorize');
authUrl.searchParams.set('client_id', 'abc123');
authUrl.searchParams.set('redirect_uri', 'https://myapp.com/callback');
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', 'openid profile email');
authUrl.searchParams.set('state', generateRandomString(32));
authUrl.searchParams.set('nonce', generateRandomString(32));

window.location.href = authUrl.toString();
```

### 3. Handle Authorization Callback

User is redirected back to your app with `code` and `state`:

```
https://myapp.com/callback?code=AUTHORIZATION_CODE&state=xyz789
```

**Validate state** (CSRF protection):
```javascript
const urlParams = new URLSearchParams(window.location.search);
const code = urlParams.get('code');
const state = urlParams.get('state');

// Verify state matches what you sent
if (state !== storedState) {
  throw new Error('State mismatch - possible CSRF attack');
}
```

### 4. Exchange Code for Tokens

**Endpoint:** `POST /oauth/token`

**For Public Clients (PKCE):**

```javascript
const response = await fetch('https://sso.bylinelms.com/oauth/token', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded'
  },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code: code,
    redirect_uri: 'https://myapp.com/callback',
    client_id: 'abc123',
    code_verifier: codeVerifier // The original verifier
  })
});

const tokens = await response.json();
// {
//   "access_token": "...",
//   "token_type": "Bearer",
//   "expires_in": 3600,
//   "scope": "openid profile email",
//   "id_token": "..."
// }
```

**For Confidential Clients:**

```javascript
const response = await fetch('https://sso.bylinelms.com/oauth/token', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    'Authorization': 'Basic ' + btoa(clientId + ':' + clientSecret) // Or send in body
  },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code: code,
    redirect_uri: 'https://myapp.com/callback',
    client_id: 'abc123',
    client_secret: 'xyz789'
  })
});
```

### 5. Use Access Token

**Call UserInfo Endpoint:**

```javascript
const userInfo = await fetch('https://sso.bylinelms.com/api/auth/userinfo', {
  headers: {
    'Authorization': `Bearer ${tokens.access_token}`
  }
});

const user = await userInfo.json();
```

**Validate ID Token (OIDC):**

```javascript
// Use a JWT library to decode and validate
const jwt = require('jsonwebtoken');
const jwksClient = require('jwks-rsa');

const client = jwksClient({
  jwksUri: 'https://sso.bylinelms.com/.well-known/jwks.json'
});

function getKey(header, callback) {
  client.getSigningKey(header.kid, (err, key) => {
    const signingKey = key.publicKey || key.rsaPublicKey;
    callback(null, signingKey);
  });
}

jwt.verify(tokens.id_token, getKey, {
  issuer: 'sso-portal',
  audience: 'abc123', // Your client_id
  algorithms: ['RS256']
}, (err, decoded) => {
  if (err) {
    console.error('Invalid ID token:', err);
  } else {
    console.log('User:', decoded);
    // Verify nonce matches
    if (decoded.nonce !== storedNonce) {
      throw new Error('Nonce mismatch');
    }
  }
});
```

---

## OpenID Connect Discovery

**Endpoint:** `GET /.well-known/openid-configuration`

Returns complete OIDC configuration:

```json
{
  "issuer": "sso-portal",
  "authorization_endpoint": "https://sso.bylinelms.com/oauth/authorize",
  "token_endpoint": "https://sso.bylinelms.com/oauth/token",
  "userinfo_endpoint": "https://sso.bylinelms.com/api/auth/userinfo",
  "jwks_uri": "https://sso.bylinelms.com/.well-known/jwks.json",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code"],
  "scopes_supported": ["openid", "profile", "email"],
  "code_challenge_methods_supported": ["S256", "plain"]
}
```

---

## Security Best Practices

1. **Always use PKCE for public clients** (mandatory)
2. **Always validate state parameter** (CSRF protection)
3. **Always validate nonce for OIDC** (replay attack prevention)
4. **Store code_verifier securely** (session storage, not localStorage)
5. **Validate redirect_uri** (must match registered URIs exactly)
6. **Use HTTPS** (required in production)
7. **Validate ID token** (check issuer, audience, expiration, nonce)
8. **Store tokens securely** (httpOnly cookies preferred over localStorage)

---

## Error Handling

All OAuth endpoints return standard OAuth 2.0 error responses:

```json
{
  "error": "invalid_request",
  "error_description": "Detailed error message"
}
```

**Common Errors:**
- `invalid_request` - Missing or invalid parameter
- `invalid_client` - Client not found or invalid credentials
- `invalid_grant` - Authorization code invalid/expired/used
- `invalid_scope` - Requested scope not allowed
- `unsupported_response_type` - Only `code` is supported
- `access_denied` - User denied authorization

---

## Migration from Legacy SSO

**Legacy Flow (Still Supported):**
- Direct token in URL: `?sso_token=...`
- Token validation via `/api/auth/validate`

**New OAuth 2.0 Flow (Recommended):**
- Authorization Code Flow
- PKCE for public clients
- Standard OAuth 2.0 / OIDC endpoints

**Migration Steps:**
1. Register OAuth client
2. Update app to use OAuth 2.0 flow
3. Test thoroughly
4. Deploy new version
5. Legacy flow can remain for backward compatibility

---

## Testing

Use OAuth 2.0 testing tools:
- **Postman** - OAuth 2.0 collection
- **oauth2.tools** - Online OAuth 2.0 playground
- **oidc-client** - JavaScript library for testing

---

**For more details, see:** `PHASE3_OAUTH_OIDC_IMPLEMENTATION.md`




