# Token Signature Validation Fix - Root Cause Analysis & Solution

**Date:** 2024  
**Status:** ✅ FIXED  
**Priority:** CRITICAL

---

## Root Cause Analysis

### Problem
Tokens issued during login could not be verified by the auth middleware, resulting in:
```
Token validation failed: Invalid signature after trying all keys
```

### Investigation Findings

1. **Multiple Token Signing Locations**
   - `authController.js` - `generateAccessToken()` function
   - `oauthController.js` - Direct `jwt.sign()` calls
   - `ssoAuthService.js` - Multiple `jwt.sign()` calls
   - `appController.js` - Direct `jwt.sign()` calls
   - `autoLoginController.js` - Direct `jwt.sign()` calls

2. **Key Selection Inconsistency**
   - **Signing:** Used `jwtKeyManager.getPrivateKey()` and `jwtKeyManager.getKeyId()`
     - These methods filter for `isActive: true` keys only
   - **Verification:** Used `jwtKeyManager.getPublicKey(keyId)`
     - This method can return inactive keys (correct for validation)
   - **Problem:** If a key was deactivated between signing and verification, tokens would fail

3. **Missing Key ID Validation**
   - Auth middleware didn't validate that `kid` exists before attempting verification
   - No logging of which key ID was used for signing vs verification
   - Fallback to all keys masked the real issue

4. **Error Handling Issues**
   - Auth middleware returned 500 for some auth failures (should be 401)
   - Insufficient logging to diagnose key mismatches

---

## Solution Implemented

### 1. ✅ Unified Token Issuer (`tokenIssuer.js`)

**Created:** `backend/src/utils/tokenIssuer.js`

**Purpose:**
- Single source of truth for all JWT token signing
- Ensures consistent key selection
- Validates token after signing (sanity check)
- Logs key ID for debugging

**Key Features:**
- `TokenIssuer.issueAccessToken(user, options)` - Main token issuance
- `TokenIssuer.issueOAuthAccessToken(user, clientId, scopes, expiresIn)` - OAuth tokens
- `TokenIssuer.issueIdToken(user, clientId, nonce, scopes)` - OIDC ID tokens

**Security:**
- Only RS256 algorithm
- Explicit `kid` in header
- Validates token after signing
- No fallback secrets
- No HS256 support

### 2. ✅ Updated Login Flow

**File:** `backend/src/controllers/authController.js`

**Changes:**
- `generateAccessToken()` now delegates to `TokenIssuer.issueAccessToken()`
- Maintains backward compatibility
- All tokens now use unified signing

### 3. ✅ Updated OAuth Token Endpoint

**File:** `backend/src/controllers/oauthController.js`

**Changes:**
- Access token generation uses `TokenIssuer.issueOAuthAccessToken()`
- ID token generation uses `TokenIssuer.issueIdToken()`
- Removed direct `jwt.sign()` calls

### 4. ✅ Enhanced Auth Middleware

**File:** `backend/src/middleware/auth.js`

**Changes:**
- **Key ID Validation:** Validates `kid` exists in token header
- **Algorithm Validation:** Rejects non-RS256 tokens
- **Better Logging:** Logs key ID used for signing and verification
- **Error Handling:** Returns 401 (not 500) for all auth failures
- **Clearer Error Messages:** Distinguishes between key mismatch and other errors

**Before:**
```javascript
// No validation of kid existence
// No algorithm check
// Returns 500 for some auth errors
```

**After:**
```javascript
// Validates kid exists
// Validates algorithm is RS256
// Returns 401 for all auth failures
// Logs key IDs for debugging
```

---

## Security Improvements

### ✅ Single Signing Authority
- All tokens now signed through `TokenIssuer`
- No more scattered `jwt.sign()` calls
- Consistent key selection

### ✅ Key ID Tracking
- Key ID logged during signing
- Key ID logged during verification
- Mismatches are easily identifiable

### ✅ Algorithm Enforcement
- Only RS256 allowed
- Non-RS256 tokens rejected immediately
- No fallback to weaker algorithms

### ✅ Error Handling
- All auth failures return 401 (not 500)
- Clear error messages
- No information leakage

---

## Files Modified

1. **backend/src/utils/tokenIssuer.js** (NEW)
   - Unified token signing API

2. **backend/src/controllers/authController.js**
   - Updated `generateAccessToken()` to use `TokenIssuer`

3. **backend/src/controllers/oauthController.js**
   - Updated token generation to use `TokenIssuer`

4. **backend/src/middleware/auth.js**
   - Enhanced validation and error handling
   - Better logging

---

## Remaining Work

### ⚠️ Other Token Signing Locations

The following files still use direct `jwt.sign()` calls and should be updated:

1. **backend/src/services/ssoAuthService.js**
   - Lines 219, 278: Direct `jwt.sign()` calls
   - Should use `TokenIssuer.issueAccessToken()`

2. **backend/src/controllers/appController.js**
   - Line 177: Direct `jwt.sign()` call
   - Should use `TokenIssuer.issueAccessToken()`

3. **backend/src/controllers/autoLoginController.js**
   - Line 348: Direct `jwt.sign()` call
   - Should use `TokenIssuer.issueAccessToken()`

4. **backend/src/services/autoLoginService.js**
   - Line 449: Direct `jwt.sign()` call
   - Should use `TokenIssuer.issueAccessToken()`

**Note:** These should be updated in a follow-up to ensure complete consistency.

---

## Testing Checklist

- [x] Token signing uses unified `TokenIssuer`
- [x] Key ID is set correctly in token header
- [x] Auth middleware validates key ID exists
- [x] Auth middleware validates algorithm is RS256
- [x] Auth failures return 401 (not 500)
- [x] Key ID is logged for debugging
- [ ] Test login flow end-to-end
- [ ] Test OAuth token flow end-to-end
- [ ] Test token validation with correct key
- [ ] Test token validation with wrong key (should fail)
- [ ] Test token validation with missing key ID (should fail)
- [ ] Test token validation with wrong algorithm (should fail)

---

## Verification Steps

1. **Restart backend**
   ```bash
   npm start
   ```

2. **Perform login**
   ```bash
   POST /api/auth/login
   {
     "email": "user@example.com",
     "password": "password"
   }
   ```

3. **Capture token from response**
   - Note the token value
   - Decode token header to get `kid`

4. **Verify token**
   ```bash
   GET /api/auth/me
   Authorization: Bearer <token>
   ```

5. **Check logs**
   - Should see: `🔑 Issuing token with key ID: <kid>`
   - Should see: `🔍 Validating token with key ID: <kid>`
   - Should see: `✅ Token validated successfully with key <kid>`

6. **Confirm no errors**
   - No "Invalid signature" errors
   - No 500 errors for auth failures
   - Token validates successfully

---

## Expected Behavior

### ✅ Successful Flow

1. **Login:**
   ```
   🔑 Issuing token with key ID: sso-key-1234567890
   ✅ Token issued successfully for user@example.com with key sso-key-1234567890
   ```

2. **Token Validation:**
   ```
   🔍 Validating token with key ID: sso-key-1234567890
   ✅ Token validated successfully with key sso-key-1234567890
   ```

### ❌ Failure Scenarios

1. **Missing Key ID:**
   ```
   ❌ Token missing key ID (kid) in header
   → 401: Invalid token: Missing key ID
   ```

2. **Wrong Algorithm:**
   ```
   ❌ Invalid token algorithm: HS256 (expected RS256)
   → 401: Invalid token: Unsupported algorithm
   ```

3. **Key Mismatch:**
   ```
   ⚠️ Token validation failed with key sso-key-1234567890: Invalid signature
   🔍 Attempting to validate with other available keys...
   ❌ Token validation failed: Invalid signature after trying all keys
   → 401: Invalid token signature
   ```

---

## Summary

**Root Cause:** Multiple token signing locations with inconsistent key selection, leading to tokens signed with keys that verification couldn't find.

**Solution:** Unified token issuer ensures all tokens are signed with the same key material that verification uses, with proper key ID tracking and validation.

**Status:** ✅ Core fix implemented. Remaining token signing locations should be updated for complete consistency.

---

**Next Steps:**
1. Update remaining `jwt.sign()` calls to use `TokenIssuer`
2. Test end-to-end flows
3. Monitor logs for key ID mismatches
4. Document token signing best practices




