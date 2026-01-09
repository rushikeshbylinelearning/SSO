const mongoose = require('mongoose');
const crypto = require('crypto');

/**
 * Authorization Code Model
 * 
 * Stores OAuth 2.0 authorization codes for Authorization Code Flow
 * Codes are short-lived and single-use
 */
const AuthorizationCodeSchema = new mongoose.Schema({
  // Authorization code (exposed to client)
  code: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  
  // Code challenge (for PKCE)
  codeChallenge: {
    type: String,
    required: false
  },
  
  // Code challenge method (S256 or plain)
  codeChallengeMethod: {
    type: String,
    enum: ['S256', 'plain'],
    required: false
  },
  
  // Client ID
  clientId: {
    type: String,
    required: true,
    index: true
  },
  
  // User ID
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  
  // Redirect URI (must match token request)
  redirectUri: {
    type: String,
    required: true
  },
  
  // Requested scopes
  scopes: [{
    type: String
  }],
  
  // Nonce (for OIDC)
  nonce: {
    type: String,
    required: false
  },
  
  // State (for CSRF protection)
  state: {
    type: String,
    required: false
  },
  
  // Expiration
  expiresAt: {
    type: Date,
    required: true,
    index: true,
    expires: 0 // MongoDB TTL index
  },
  
  // Usage tracking
  used: {
    type: Boolean,
    default: false,
    index: true
  },
  
  usedAt: {
    type: Date,
    default: null
  },
  
  // Creation metadata
  createdAt: {
    type: Date,
    default: Date.now
  },
  
  // IP address where code was issued
  issuedFrom: {
    type: String,
    default: null
  }
}, {
  timestamps: true
});

// Indexes
AuthorizationCodeSchema.index({ code: 1, used: 1 });
AuthorizationCodeSchema.index({ clientId: 1, user: 1 });
AuthorizationCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Generate authorization code
 */
AuthorizationCodeSchema.statics.generateCode = function() {
  return crypto.randomBytes(32).toString('base64url');
};

/**
 * Create authorization code
 */
AuthorizationCodeSchema.statics.createCode = async function(data) {
  const code = this.generateCode();
  const expiresAt = new Date(Date.now() + (10 * 60 * 1000)); // 10 minutes
  
  const authCode = new this({
    code,
    codeChallenge: data.codeChallenge,
    codeChallengeMethod: data.codeChallengeMethod,
    clientId: data.clientId,
    user: data.user,
    redirectUri: data.redirectUri,
    scopes: data.scopes || [],
    nonce: data.nonce,
    state: data.state,
    expiresAt,
    issuedFrom: data.ipAddress
  });
  
  await authCode.save();
  
  console.log(`✅ Authorization code created: ${code.substring(0, 8)}... (expires in 10 minutes)`);
  
  return authCode;
};

/**
 * Verify code challenge (for PKCE)
 */
AuthorizationCodeSchema.methods.verifyCodeChallenge = function(codeVerifier) {
  if (!this.codeChallenge) {
    // No PKCE required
    return true;
  }
  
  if (!codeVerifier) {
    return false;
  }
  
  const crypto = require('crypto');
  
  if (this.codeChallengeMethod === 'S256') {
    // SHA256 hash of verifier, base64url encoded
    const hash = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    return hash === this.codeChallenge;
  } else if (this.codeChallengeMethod === 'plain') {
    // Plain comparison (less secure, not recommended)
    return codeVerifier === this.codeChallenge;
  }
  
  return false;
};

/**
 * Mark code as used
 */
AuthorizationCodeSchema.methods.markAsUsed = async function() {
  this.used = true;
  this.usedAt = new Date();
  await this.save();
};

/**
 * Clean up expired codes
 */
AuthorizationCodeSchema.statics.cleanupExpired = async function() {
  const result = await this.deleteMany({
    expiresAt: { $lt: new Date() }
  });
  
  if (result.deletedCount > 0) {
    console.log(`🧹 Cleaned up ${result.deletedCount} expired authorization codes`);
  }
  
  return result.deletedCount;
};

module.exports = mongoose.model('AuthorizationCode', AuthorizationCodeSchema);




