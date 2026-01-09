# Phase 4: Session Management & Global Logout Implementation

**Date:** 2024  
**Status:** ✅ COMPLETED  
**Priority:** HIGH

---

## Overview

Phase 4 implements comprehensive session management and global logout capabilities, bringing the system to enterprise-grade session control similar to Google Workspace and Keycloak.

---

## 1. ✅ User Session Tracking

### UserSession Model (`backend/src/models/UserSession.js`)

**Features:**
- Tracks active user authentication sessions across devices
- Device information (user agent, IP, browser, OS, device type)
- Session metadata (creation time, last activity, expiration)
- Revocation support with reason tracking
- OAuth/OIDC client information
- Token ID (jti) linking for token revocation

**Key Methods:**
- `createSession()` - Create new session
- `revokeUserSessions()` - Revoke all sessions for a user
- `revokeOtherUserSessions()` - Revoke all except current
- `getUserSessions()` - Get all sessions for a user
- `getConcurrentSessionCount()` - Get active session count
- `enforceConcurrentLimit()` - Enforce session limits
- `updateActivity()` - Update last activity timestamp

**Device Detection:**
- Automatically parses user agent
- Detects device type (desktop, mobile, tablet)
- Identifies browser (Chrome, Firefox, Safari, Edge, Opera)
- Identifies OS (Windows, macOS, Linux, Android, iOS)

---

## 2. ✅ Session Creation on Login

**File:** `backend/src/controllers/authController.js`

**Implementation:**
- Creates user session on successful login
- Extracts token ID (jti) if available
- Captures device information (user agent, IP)
- Sets expiration to match token expiration (15 minutes)
- Enforces concurrent session limits

**Code:**
```javascript
// Create session
await UserSession.createSession(
  user._id,
  tokenId,
  {
    userAgent: req.get('user-agent'),
    ipAddress: req.ip
  },
  15, // 15 minutes
  null, // clientId (standard login)
  'standard'
);

// Enforce concurrent session limit
const maxSessions = parseInt(process.env.MAX_CONCURRENT_SESSIONS || '5');
await UserSession.enforceConcurrentLimit(user._id, maxSessions);
```

---

## 3. ✅ Concurrent Session Limits

**Feature:**
- Configurable maximum concurrent sessions per user
- Default: 5 sessions (configurable via `MAX_CONCURRENT_SESSIONS`)
- Automatically revokes oldest sessions when limit exceeded
- Revocation reason: `'concurrent_limit'`

**Implementation:**
- `enforceConcurrentLimit()` method in UserSession model
- Called automatically on login
- Revokes sessions based on last activity (oldest first)

---

## 4. ✅ Global Logout

### User Endpoints

**POST /api/sessions/revoke-all**
- Revokes all sessions for the current user
- Used for global logout (all devices)
- Also triggers token revocation
- Triggers OIDC backchannel logout

**POST /api/sessions/revoke-others**
- Revokes all other sessions except the current one
- Useful for "logout other devices" feature
- Keeps current session active

**DELETE /api/sessions/:sessionId**
- Revokes a specific session
- User can only revoke their own sessions
- Also revokes associated token if tokenId is available

### Integration with Logout Endpoint

**File:** `backend/src/controllers/authController.js`

**Implementation:**
- On logout, revokes all user sessions
- Sends OIDC backchannel logout (best effort, non-blocking)
- Also revokes auto-login sessions (legacy)

---

## 5. ✅ Admin Session Termination

### Admin Endpoints

**GET /api/sessions/admin/:userId**
- Get all sessions for a specific user (admin only)
- Includes revoked sessions if `includeRevoked=true`
- Shows device information, last activity, revocation reason

**POST /api/sessions/admin/:userId/revoke-all**
- Admin can revoke all sessions for any user
- Revocation reason: `'admin_termination'`
- Useful for security incidents or account management

**Security:**
- Requires `requireAdmin` middleware
- Logs admin actions
- Can be used for security incident response

---

## 6. ✅ Session Activity Tracking

**File:** `backend/src/middleware/auth.js`

**Implementation:**
- Updates session last activity on each authenticated request
- Done asynchronously (non-blocking)
- Uses token ID (jti) to find session
- Helps identify active vs inactive sessions

**Code:**
```javascript
setImmediate(async () => {
  try {
    const UserSession = require('../models/UserSession');
    const tokenId = decoded.jti || null;
    
    if (tokenId) {
      const session = await UserSession.findOne({ tokenId, revoked: false });
      if (session && session.isValid()) {
        await session.updateActivity();
      }
    }
  } catch (sessionError) {
    // Non-critical, don't log
  }
});
```

---

## 7. ✅ OIDC Backchannel Logout

### BackchannelLogoutService (`backend/src/services/backchannelLogout.js`)

**Features:**
- Implements OIDC Back-Channel Logout (BCL) per spec
- Sends logout tokens to registered OAuth clients
- Generates JWT logout tokens with proper claims
- Best-effort delivery (non-blocking)

**Logout Token Claims:**
- `iss` - Issuer
- `sub` - Subject (user ID)
- `aud` - Audience (client ID)
- `iat` - Issued at
- `jti` - JWT ID (unique)
- `events` - Backchannel logout event
- `sid` - Session ID (optional)

**Implementation:**
- Called automatically on global logout
- Sends to all OAuth clients with `backchannelLogoutUri` configured
- Non-blocking (doesn't delay logout response)
- Logs failures but doesn't fail logout

**OAuthClient Model Update:**
- Added `backchannelLogoutUri` field
- Validates URL format
- Optional (only for clients that support BCL)

---

## 8. ✅ Session Listing & Management

### User Endpoints

**GET /api/sessions**
- List all active sessions for current user
- Shows device info, last activity, creation time
- Excludes revoked sessions by default
- Includes `includeRevoked=true` query param option

**GET /api/sessions/stats**
- Get session statistics
- Active sessions count
- Total sessions count
- Revoked sessions count

---

## 9. ✅ Integration Points

### Login Flow
1. User logs in
2. Token issued
3. User session created
4. Concurrent session limit enforced
5. Session tracked in database

### Request Flow
1. Token validated
2. Session activity updated (async)
3. Request proceeds

### Logout Flow
1. User logs out
2. All user sessions revoked
3. Tokens revoked
4. OIDC backchannel logout sent (async)
5. Cookies cleared
6. Response sent

### Password Change (Future)
- Should revoke all sessions
- Revocation reason: `'password_change'`
- Triggers backchannel logout

---

## Files Created

1. **backend/src/models/UserSession.js** (400+ lines)
   - User session model with device tracking
   - Session management methods
   - Concurrent limit enforcement

2. **backend/src/controllers/sessionController.js** (250+ lines)
   - Session management endpoints
   - Admin session termination
   - Session statistics

3. **backend/src/routes/userSessions.js** (50 lines)
   - Session management routes
   - Admin routes

4. **backend/src/services/backchannelLogout.js** (200+ lines)
   - OIDC backchannel logout service
   - Logout token generation
   - Client notification

---

## Files Modified

1. **backend/src/models/OAuthClient.js**
   - Added `backchannelLogoutUri` field

2. **backend/src/controllers/authController.js**
   - Session creation on login
   - Global logout with session revocation
   - Backchannel logout integration

3. **backend/src/middleware/auth.js**
   - Session activity tracking

4. **backend/server.js**
   - Added user session routes

---

## Configuration

### Environment Variables

```bash
# Maximum concurrent sessions per user (default: 5)
MAX_CONCURRENT_SESSIONS=5
```

---

## API Endpoints

### User Endpoints

- `GET /api/sessions` - List user sessions
- `GET /api/sessions/stats` - Get session statistics
- `DELETE /api/sessions/:sessionId` - Revoke specific session
- `POST /api/sessions/revoke-all` - Global logout (all devices)
- `POST /api/sessions/revoke-others` - Logout other devices

### Admin Endpoints

- `GET /api/sessions/admin/:userId` - Get user sessions (admin)
- `POST /api/sessions/admin/:userId/revoke-all` - Revoke user sessions (admin)

---

## Security Features

✅ **Session Tracking**
- Device fingerprinting
- IP address tracking
- Last activity monitoring

✅ **Concurrent Limits**
- Prevents session abuse
- Configurable per environment
- Automatic cleanup

✅ **Global Logout**
- Revokes all sessions
- Revokes all tokens
- OIDC backchannel logout

✅ **Admin Control**
- Admin can terminate any user's sessions
- Audit trail (revocation reason)
- Security incident response

✅ **Token-Session Linking**
- Sessions linked to token IDs (jti)
- Token revocation triggers session check
- Session revocation triggers token revocation

---

## Testing Checklist

- [ ] Login creates session
- [ ] Session appears in `/api/sessions`
- [ ] Concurrent session limit enforced
- [ ] Global logout revokes all sessions
- [ ] Revoke other sessions works
- [ ] Admin can view user sessions
- [ ] Admin can revoke user sessions
- [ ] Session activity updates on requests
- [ ] Expired sessions auto-cleanup
- [ ] Backchannel logout sent (if configured)
- [ ] Device information captured correctly

---

## Usage Examples

### Get User Sessions
```bash
GET /api/sessions
Authorization: Bearer <token>

Response:
{
  "success": true,
  "sessions": [
    {
      "sessionId": "abc123...",
      "deviceInfo": {
        "userAgent": "Mozilla/5.0...",
        "ipAddress": "192.168.1.1",
        "deviceType": "desktop",
        "browser": "Chrome",
        "os": "Windows"
      },
      "lastActivity": "2024-01-01T12:00:00Z",
      "createdAt": "2024-01-01T11:45:00Z",
      "expiresAt": "2024-01-01T12:00:00Z",
      "revoked": false
    }
  ]
}
```

### Global Logout
```bash
POST /api/sessions/revoke-all
Authorization: Bearer <token>

Response:
{
  "success": true,
  "message": "All sessions revoked successfully",
  "revokedCount": 3
}
```

### Admin Revoke User Sessions
```bash
POST /api/sessions/admin/:userId/revoke-all
Authorization: Bearer <admin_token>

Response:
{
  "success": true,
  "message": "Revoked 5 sessions for user user@example.com",
  "revokedCount": 5
}
```

---

## Next Steps

1. **Password Change Integration:**
   - Revoke all sessions on password change
   - Add revocation reason: `'password_change'`

2. **Session Refresh:**
   - Implement session refresh mechanism
   - Extend session expiration on activity

3. **Session Notifications:**
   - Notify user of new device login
   - Email alerts for suspicious activity

4. **Session Analytics:**
   - Track session patterns
   - Identify suspicious behavior

---

**Phase 4 Status: ✅ COMPLETE**

Session management and global logout are now fully implemented with:
- ✅ Central session tracking
- ✅ Device management
- ✅ Concurrent session limits
- ✅ Global logout
- ✅ Admin session termination
- ✅ OIDC backchannel logout support

The system now provides enterprise-grade session control similar to Google Workspace and Keycloak.




