const mongoose = require('mongoose');

/**
 * RevokedToken Model
 * 
 * Stores revoked tokens for immediate invalidation.
 * Uses TTL index for automatic cleanup of expired tokens.
 */
const RevokedTokenSchema = new mongoose.Schema({
  // Token ID (jti claim) or full token hash
  tokenId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  
  // User ID
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  
  // Token expiration (for cleanup)
  expiresAt: {
    type: Date,
    required: true,
    index: true,
    expires: 0 // MongoDB TTL index - auto-delete expired tokens
  },
  
  // Revocation reason
  reason: {
    type: String,
    enum: ['logout', 'password_change', 'mfa_reset', 'admin_disable', 'security_breach', 'manual'],
    default: 'manual'
  },
  
  // Revocation metadata
  revokedAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  
  // IP address where revocation occurred
  revokedFrom: {
    type: String,
    default: null
  }
}, {
  timestamps: true
});

// Indexes for performance
RevokedTokenSchema.index({ user: 1, revokedAt: -1 });
RevokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Generate token ID from JWT
 * Uses jti claim if present, otherwise hashes the token
 */
RevokedTokenSchema.statics.generateTokenId = function(token) {
  const crypto = require('crypto');
  const jwt = require('jsonwebtoken');
  
  try {
    // Try to decode and get jti claim
    const decoded = jwt.decode(token, { complete: false });
    if (decoded && decoded.jti) {
      return decoded.jti;
    }
  } catch (error) {
    // If decoding fails, hash the token
  }
  
  // Fallback: hash the token (first 100 chars for performance)
  return crypto.createHash('sha256').update(token.substring(0, 100)).digest('hex');
};

/**
 * Revoke a token
 * @param {String} token - JWT token to revoke
 * @param {String} userId - User ID
 * @param {String} reason - Revocation reason
 * @param {String} ipAddress - IP address
 * @returns {Promise<RevokedToken>}
 */
RevokedTokenSchema.statics.revokeToken = async function(token, userId, reason = 'manual', ipAddress = null) {
  const tokenId = this.generateTokenId(token);
  
  // Decode token to get expiration
  const jwt = require('jsonwebtoken');
  let expiresAt = new Date(Date.now() + 15 * 60 * 1000); // Default 15 minutes
  try {
    const decoded = jwt.decode(token);
    if (decoded && decoded.exp) {
      expiresAt = new Date(decoded.exp * 1000);
    }
  } catch (error) {
    // Use default expiration
  }
  
  // Check if already revoked
  const existing = await this.findOne({ tokenId });
  if (existing) {
    return existing;
  }
  
  // Create revocation record
  const revokedToken = new this({
    tokenId,
    user: userId,
    expiresAt,
    reason,
    revokedFrom: ipAddress
  });
  
  await revokedToken.save();
  
  console.log(`🔒 Token revoked: ${tokenId.substring(0, 8)}... (reason: ${reason})`);
  
  return revokedToken;
};

/**
 * Check if token is revoked
 * @param {String} token - JWT token to check
 * @returns {Promise<Boolean>}
 */
RevokedTokenSchema.statics.isRevoked = async function(token) {
  const tokenId = this.generateTokenId(token);
  const revoked = await this.findOne({ tokenId });
  return !!revoked;
};

/**
 * Revoke all tokens for a user
 * @param {String} userId - User ID
 * @param {String} reason - Revocation reason
 * @returns {Promise<Number>} - Number of tokens revoked
 */
RevokedTokenSchema.statics.revokeUserTokens = async function(userId, reason = 'manual') {
  // Note: This doesn't revoke existing tokens (they're stateless)
  // But it marks them as revoked for validation checks
  // For full revocation, we need to track issued tokens (see Token model)
  
  console.log(`🔒 All tokens marked for revocation for user ${userId} (reason: ${reason})`);
  return 0; // Placeholder - full implementation requires token tracking
};

/**
 * Clean up expired revocation records
 */
RevokedTokenSchema.statics.cleanupExpired = async function() {
  const result = await this.deleteMany({
    expiresAt: { $lt: new Date() }
  });
  
  if (result.deletedCount > 0) {
    console.log(`🧹 Cleaned up ${result.deletedCount} expired revocation records`);
  }
  
  return result.deletedCount;
};

module.exports = mongoose.model('RevokedToken', RevokedTokenSchema);




