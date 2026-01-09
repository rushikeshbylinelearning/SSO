# Phase 6: Service-to-Service Authentication & Conditional Access

**Date:** 2024  
**Status:** ✅ COMPLETED  
**Priority:** HIGH

---

## Overview

Phase 6 implements service-to-service authentication using OAuth 2.0 Client Credentials Flow and foundational conditional access controls, bringing the system closer to enterprise-grade Zero Trust architecture.

---

## 1. ✅ OAuth 2.0 Client Credentials Flow

### Implementation

**File:** `backend/src/controllers/oauthController.js`

**Features:**
- Full OAuth 2.0 Client Credentials Flow support
- Service-to-service authentication
- No user context (machine-to-machine)
- Short-lived access tokens (1 hour)
- Scope-based permissions

**Endpoint:**
```
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials
&client_id=<client_id>
&client_secret=<client_secret>
&scope=<scopes>
```

**Response:**
```json
{
  "access_token": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "service:read service:write"
}
```

**Token Claims:**
- `sub`: Client ID (not user ID)
- `iss`: `sso-portal`
- `aud`: Client ID
- `scope`: Granted scopes
- `grant_type`: `client_credentials`
- `jti`: JWT ID for revocation

**Security:**
- Requires `client_secret` (confidential clients only)
- Validates client supports `client_credentials` grant
- Validates requested scopes
- IP-based conditional access (for service accounts)

---

## 2. ✅ Service Account Model

### ServiceAccount Model (`backend/src/models/ServiceAccount.js`)

**Features:**
- Service account management
- OAuth client integration
- IP allow/deny lists
- Usage tracking
- Scope management

**Fields:**
- `accountId`: Unique service account identifier
- `name`: Service account name
- `description`: Description
- `oauthClient`: Reference to OAuth client
- `scopes`: Allowed scopes
- `allowedIPs`: IP allowlist (CIDR supported)
- `deniedIPs`: IP denylist (CIDR supported)
- `lastUsed`: Last usage timestamp
- `lastUsedIP`: Last used IP address
- `usageCount`: Usage statistics
- `isActive`: Active status

**Methods:**
- `validateIP(ipAddress)`: Validate IP against allow/deny lists
- `recordUsage(ipAddress)`: Record usage statistics
- `createServiceAccount(data)`: Static method to create service account with OAuth client

**IP Validation:**
- Supports CIDR notation (e.g., `192.168.1.0/24`)
- Denylist checked first
- Allowlist enforced if configured
- Returns `{ allowed: boolean, reason?: string }`

---

## 3. ✅ Service Account Management API

### Endpoints

**POST /api/service-accounts** (Admin only)
- Create new service account
- Automatically creates OAuth client
- Returns `client_id` and `client_secret` (shown once)

**GET /api/service-accounts** (Admin only)
- List all service accounts
- Includes usage statistics

**GET /api/service-accounts/:id** (Admin only)
- Get service account details

**PUT /api/service-accounts/:id** (Admin only)
- Update service account
- Can update scopes, IP lists, name, description

**DELETE /api/service-accounts/:id** (Admin only)
- Delete service account
- Also deletes associated OAuth client

**POST /api/service-accounts/:id/rotate-secret** (Admin only)
- Rotate client secret
- Returns new secret (shown once)

---

## 4. ✅ IP Allow/Deny Rules

### Service Account IP Rules

**Implementation:**
- Service accounts can have IP allow/deny lists
- Validated during client credentials flow
- Supports CIDR notation for subnet matching
- Denylist checked first, then allowlist

**Example:**
```javascript
{
  allowedIPs: ['192.168.1.0/24', '10.0.0.1'],
  deniedIPs: ['192.168.1.100']
}
```

**Validation Flow:**
1. Check if IP is in denylist → Deny
2. If allowlist exists, check if IP is in allowlist → Allow/Deny
3. If no allowlist, allow by default

### User IP Rules (Foundation)

**User Model Updates:**
- Added `allowedIPs` field
- Added `deniedIPs` field
- Supports CIDR notation

**Note:** User IP validation is implemented in the model but not yet enforced in middleware. This provides the foundation for future enforcement.

---

## 5. ✅ Device Fingerprinting

### Implementation

**File:** `backend/src/middleware/conditionalAccess.js`

**Features:**
- Generates device fingerprint from request headers
- Uses SHA-256 hash of:
  - User-Agent
  - Accept-Language
  - Accept-Encoding
  - IP Address
  - Accept header

**Method:**
```javascript
generateDeviceFingerprint(req) → String
```

**User Model:**
- Added `trustedDevices` array
- Stores device fingerprint and metadata
- Tracks `trustedAt` and `lastUsed` timestamps

**Usage:**
- Fingerprint generated on each request
- Stored in `req.deviceFingerprint`
- Can be used for:
  - Trusted device detection
  - New device alerts
  - Step-up MFA triggers

---

## 6. ✅ Step-Up MFA Foundation

### User Model Updates

**Fields Added:**
- `stepUpMFAEnabled`: Enable/disable step-up MFA
- `stepUpMFATriggers`: Configuration object
  - `sensitiveActions`: Require MFA for sensitive actions
  - `newDevice`: Require MFA for new devices
  - `newLocation`: Require MFA for new locations
  - `afterHours`: Require MFA after hours

### Conditional Access Middleware

**File:** `backend/src/middleware/conditionalAccess.js`

**Methods:**
- `checkStepUpMFA(user, action, context)`: Check if step-up MFA is required
- `checkIPRules(userId, ipAddress)`: Check IP allow/deny rules
- `conditionalAccess`: Middleware for conditional access checks

**Note:** Step-up MFA logic is implemented as a foundation. Full MFA implementation (Phase 2) will integrate with this.

---

## 7. ✅ Integration Points

### OAuth Token Endpoint

**Client Credentials Flow:**
1. Validate `client_id` and `client_secret`
2. Check if client supports `client_credentials` grant
3. If service account, validate IP address
4. Validate requested scopes
5. Generate access token with `sub=client_id`
6. Return token response

### Service Account Usage

**Flow:**
1. Service account authenticates via `/oauth/token`
2. IP validation performed
3. Usage recorded (IP, timestamp, count)
4. Access token issued
5. Token can be used for API calls

---

## Files Created

1. **backend/src/models/ServiceAccount.js** (300+ lines)
   - Service account model
   - IP validation logic
   - Usage tracking

2. **backend/src/controllers/serviceAccountController.js** (250+ lines)
   - Service account CRUD operations
   - Secret rotation

3. **backend/src/routes/serviceAccounts.js** (20 lines)
   - Service account routes

4. **backend/src/middleware/conditionalAccess.js** (200+ lines)
   - Conditional access middleware
   - Device fingerprinting
   - IP validation
   - Step-up MFA foundation

---

## Files Modified

1. **backend/src/models/User.js**
   - Added `allowedIPs` and `deniedIPs` fields
   - Added `trustedDevices` array
   - Added `stepUpMFAEnabled` and `stepUpMFATriggers` fields

2. **backend/src/controllers/oauthController.js**
   - Added `handleClientCredentials()` method
   - Updated token endpoint to support `client_credentials` grant
   - Added service account IP validation
   - Updated OIDC discovery to include `client_credentials` grant

3. **backend/src/models/OAuthClient.js**
   - Already supports `client_credentials` in `grantTypes` enum

4. **backend/server.js**
   - Added service account routes

---

## Configuration

### Environment Variables

No new environment variables required. Service account IP rules are configured per account.

### OAuth Client Configuration

Service accounts require:
- `clientType`: `'confidential'`
- `grantTypes`: Must include `'client_credentials'`
- `pkceRequired`: `false`
- `supportsOIDC`: `false` (optional)

---

## API Examples

### Create Service Account

```bash
POST /api/service-accounts
Authorization: Bearer <admin_token>
Content-Type: application/json

{
  "name": "API Service",
  "description": "Service account for internal API",
  "scopes": ["service:read", "service:write"],
  "allowedIPs": ["192.168.1.0/24"],
  "deniedIPs": []
}

Response:
{
  "success": true,
  "serviceAccount": {
    "accountId": "svc-abc123...",
    "name": "API Service",
    "clientId": "client_xyz...",
    "clientSecret": "secret_abc...", // Only shown once!
    "scopes": ["service:read", "service:write"],
    "allowedIPs": ["192.168.1.0/24"]
  },
  "message": "Service account created successfully..."
}
```

### Authenticate with Client Credentials

```bash
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials
&client_id=client_xyz...
&client_secret=secret_abc...
&scope=service:read service:write

Response:
{
  "access_token": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "service:read service:write"
}
```

### Use Service Account Token

```bash
GET /api/protected-endpoint
Authorization: Bearer <service_account_token>

Response:
{
  "data": "..."
}
```

---

## Security Features

✅ **OAuth 2.0 Client Credentials Flow**
- Standard-compliant implementation
- Confidential client authentication
- Scope-based permissions

✅ **IP-Based Conditional Access**
- Allow/deny lists for service accounts
- CIDR notation support
- Real-time IP validation

✅ **Device Fingerprinting**
- SHA-256 hash of device characteristics
- Trusted device tracking
- New device detection

✅ **Step-Up MFA Foundation**
- Configuration model in place
- Trigger conditions defined
- Ready for MFA integration (Phase 2)

✅ **Service Account Management**
- Admin-only creation
- Secret rotation
- Usage tracking
- IP rule management

---

## Testing Checklist

- [ ] Create service account
- [ ] Authenticate with client credentials
- [ ] Validate IP allowlist
- [ ] Validate IP denylist
- [ ] Test CIDR notation
- [ ] Use service account token for API calls
- [ ] Rotate service account secret
- [ ] Update service account scopes
- [ ] Delete service account
- [ ] Device fingerprint generation
- [ ] Trusted device tracking

---

## Usage Examples

### Service Account with IP Restrictions

```javascript
// Create service account
const serviceAccount = await ServiceAccount.createServiceAccount({
  name: 'Production API',
  scopes: ['api:read', 'api:write'],
  allowedIPs: ['10.0.0.0/8', '192.168.1.100'],
  deniedIPs: ['10.0.0.50'],
  createdBy: adminUserId
});

// Authenticate (from allowed IP)
const tokenResponse = await fetch('/oauth/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: serviceAccount.clientId,
    client_secret: serviceAccount.clientSecret,
    scope: 'api:read api:write'
  })
});

// Use token
const apiResponse = await fetch('/api/data', {
  headers: {
    'Authorization': `Bearer ${tokenResponse.access_token}`
  }
});
```

### Device Fingerprinting

```javascript
// In middleware
const fingerprint = generateDeviceFingerprint(req);
req.deviceFingerprint = fingerprint;

// Check if device is trusted
const user = await User.findById(req.user.id);
const isTrusted = user.trustedDevices.some(
  device => device.deviceFingerprint === fingerprint
);

if (!isTrusted && user.stepUpMFATriggers.newDevice) {
  // Require step-up MFA
}
```

---

## Next Steps

1. **Enforce User IP Rules:**
   - Add middleware to enforce user IP allow/deny lists
   - Integrate with auth middleware

2. **Step-Up MFA Integration:**
   - Integrate with Phase 2 MFA implementation
   - Implement trigger logic
   - Add MFA challenge endpoints

3. **Advanced Conditional Access:**
   - Location-based rules (geolocation)
   - Time-based rules (after hours)
   - Risk-based authentication
   - Device compliance checks

4. **Service Account Enhancements:**
   - Rate limiting per service account
   - Audit logging
   - Automatic secret rotation
   - Service account groups

---

**Phase 6 Status: ✅ COMPLETE**

Service-to-service authentication and conditional access foundation are now fully implemented with:
- ✅ OAuth 2.0 Client Credentials Flow
- ✅ Service account management
- ✅ IP allow/deny rules
- ✅ Device fingerprinting
- ✅ Step-up MFA foundation

The system now supports enterprise-grade service-to-service authentication and has the foundation for advanced conditional access controls.



