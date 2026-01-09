const mongoose = require('mongoose');
const crypto = require('crypto');

/**
 * UserSession Model
 * 
 * Tracks active user authentication sessions across devices
 * Used for:
 * - Session management
 * - Device tracking
 * - Concurrent session limits
 * - Global logout
 * - Admin session termination
 */
const UserSessionSchema = new mongoose.Schema({
  // User reference
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  
  // Session identifier (unique per session)
  sessionId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  
  // JWT token ID (jti) if available, for token revocation
  tokenId: {
    type: String,
    index: true,
    sparse: true // Allow null values
  },
  
  // Device information
  deviceInfo: {
    userAgent: {
      type: String,
      default: 'Unknown'
    },
    ipAddress: {
      type: String,
      default: 'Unknown'
    },
    deviceType: {
      type: String,
      enum: ['desktop', 'mobile', 'tablet', 'unknown'],
      default: 'unknown'
    },
    browser: {
      type: String,
      default: 'Unknown'
    },
    os: {
      type: String,
      default: 'Unknown'
    }
  },
  
  // Session metadata
  lastActivity: {
    type: Date,
    default: Date.now,
    index: true
  },
  
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  
  expiresAt: {
    type: Date,
    required: true,
    index: true,
    expires: 0 // MongoDB TTL index for automatic cleanup
  },
  
  // Revocation
  revoked: {
    type: Boolean,
    default: false,
    index: true
  },
  
  revokedAt: {
    type: Date,
    default: null
  },
  
  // Revocation reason
  revocationReason: {
    type: String,
    enum: ['user_logout', 'global_logout', 'admin_termination', 'password_change', 'security_breach', 'other'],
    default: null
  },
  
  // OAuth/OIDC client information (if applicable)
  clientId: {
    type: String,
    default: null,
    index: true
  },
  
  // Session type
  sessionType: {
    type: String,
    enum: ['standard', 'oauth', 'oidc'],
    default: 'standard'
  }
}, {
  timestamps: true
});

// Indexes for performance
UserSessionSchema.index({ userId: 1, revoked: 1, expiresAt: 1 });
UserSessionSchema.index({ sessionId: 1, revoked: 1 });
UserSessionSchema.index({ tokenId: 1 });
UserSessionSchema.index({ lastActivity: -1 });

/**
 * Generate a secure session ID
 */
UserSessionSchema.statics.generateSessionId = function() {
  return crypto.randomBytes(32).toString('hex');
};

/**
 * Parse user agent to extract device information
 */
UserSessionSchema.statics.parseUserAgent = function(userAgent) {
  if (!userAgent || typeof userAgent !== 'string') {
    return {
      deviceType: 'unknown',
      browser: 'Unknown',
      os: 'Unknown'
    };
  }
  
  const ua = userAgent.toLowerCase();
  
  // Detect device type
  let deviceType = 'desktop';
  if (ua.includes('mobile') || ua.includes('android') || ua.includes('iphone')) {
    deviceType = 'mobile';
  } else if (ua.includes('tablet') || ua.includes('ipad')) {
    deviceType = 'tablet';
  }
  
  // Detect browser
  let browser = 'Unknown';
  if (ua.includes('chrome') && !ua.includes('edg')) {
    browser = 'Chrome';
  } else if (ua.includes('firefox')) {
    browser = 'Firefox';
  } else if (ua.includes('safari') && !ua.includes('chrome')) {
    browser = 'Safari';
  } else if (ua.includes('edg')) {
    browser = 'Edge';
  } else if (ua.includes('opera') || ua.includes('opr')) {
    browser = 'Opera';
  }
  
  // Detect OS
  let os = 'Unknown';
  if (ua.includes('windows')) {
    os = 'Windows';
  } else if (ua.includes('mac os') || ua.includes('macos')) {
    os = 'macOS';
  } else if (ua.includes('linux')) {
    os = 'Linux';
  } else if (ua.includes('android')) {
    os = 'Android';
  } else if (ua.includes('ios') || ua.includes('iphone') || ua.includes('ipad')) {
    os = 'iOS';
  }
  
  return {
    deviceType,
    browser,
    os
  };
};

/**
 * Create a new user session
 * @param {Object} userId - User ID
 * @param {String} tokenId - JWT token ID (jti) if available
 * @param {Object} deviceInfo - { userAgent, ipAddress }
 * @param {Number} expiresInMinutes - Session expiration in minutes (default: 15)
 * @param {String} clientId - OAuth client ID (optional)
 * @param {String} sessionType - Session type (default: 'standard')
 * @returns {Promise<UserSession>}
 */
UserSessionSchema.statics.createSession = async function(userId, tokenId = null, deviceInfo = {}, expiresInMinutes = 15, clientId = null, sessionType = 'standard') {
  const sessionId = this.generateSessionId();
  const expiresAt = new Date(Date.now() + (expiresInMinutes * 60 * 1000));
  
  // Parse user agent
  const parsedDeviceInfo = this.parseUserAgent(deviceInfo.userAgent);
  
  const session = new this({
    userId,
    sessionId,
    tokenId,
    deviceInfo: {
      userAgent: deviceInfo.userAgent || 'Unknown',
      ipAddress: deviceInfo.ipAddress || 'Unknown',
      ...parsedDeviceInfo
    },
    expiresAt,
    clientId,
    sessionType
  });
  
  await session.save();
  
  console.log(`✅ User session created: ${sessionId.substring(0, 8)}... for user ${userId} (expires in ${expiresInMinutes} minutes)`);
  
  return session;
};

/**
 * Update session last activity
 */
UserSessionSchema.methods.updateActivity = async function() {
  this.lastActivity = new Date();
  await this.save();
};

/**
 * Revoke session
 */
UserSessionSchema.methods.revoke = async function(reason = 'user_logout') {
  this.revoked = true;
  this.revokedAt = new Date();
  this.revocationReason = reason;
  await this.save();
  
  console.log(`🔒 Session revoked: ${this.sessionId.substring(0, 8)}... (reason: ${reason})`);
};

/**
 * Revoke all sessions for a user
 */
UserSessionSchema.statics.revokeUserSessions = async function(userId, reason = 'global_logout') {
  const result = await this.updateMany(
    { userId, revoked: false, expiresAt: { $gt: new Date() } },
    { 
      revoked: true, 
      revokedAt: new Date(),
      revocationReason: reason
    }
  );
  
  console.log(`🔒 Revoked ${result.modifiedCount} active sessions for user ${userId} (reason: ${reason})`);
  return result.modifiedCount;
};

/**
 * Revoke all sessions for a user except the current one
 */
UserSessionSchema.statics.revokeOtherUserSessions = async function(userId, currentSessionId, reason = 'global_logout') {
  const result = await this.updateMany(
    { 
      userId, 
      sessionId: { $ne: currentSessionId },
      revoked: false, 
      expiresAt: { $gt: new Date() } 
    },
    { 
      revoked: true, 
      revokedAt: new Date(),
      revocationReason: reason
    }
  );
  
  console.log(`🔒 Revoked ${result.modifiedCount} other sessions for user ${userId} (reason: ${reason})`);
  return result.modifiedCount;
};

/**
 * Get active sessions for a user
 */
UserSessionSchema.statics.getUserSessions = async function(userId, includeRevoked = false) {
  const query = { userId };
  
  if (!includeRevoked) {
    query.revoked = false;
    query.expiresAt = { $gt: new Date() };
  }
  
  return this.find(query)
    .sort({ lastActivity: -1 })
    .select('sessionId deviceInfo lastActivity createdAt expiresAt revoked revokedAt revocationReason clientId sessionType');
};

/**
 * Get session by session ID
 */
UserSessionSchema.statics.getSession = async function(sessionId) {
  return this.findOne({ sessionId });
};

/**
 * Check if session is valid
 */
UserSessionSchema.methods.isValid = function() {
  return !this.revoked && this.expiresAt > new Date();
};

/**
 * Get concurrent session count for a user
 */
UserSessionSchema.statics.getConcurrentSessionCount = async function(userId) {
  return this.countDocuments({
    userId,
    revoked: false,
    expiresAt: { $gt: new Date() }
  });
};

/**
 * Enforce concurrent session limit
 * Revokes oldest sessions if limit is exceeded
 */
UserSessionSchema.statics.enforceConcurrentLimit = async function(userId, maxSessions = 5) {
  const activeSessions = await this.find({
    userId,
    revoked: false,
    expiresAt: { $gt: new Date() }
  }).sort({ lastActivity: 1 }); // Oldest first
  
  if (activeSessions.length > maxSessions) {
    const sessionsToRevoke = activeSessions.slice(0, activeSessions.length - maxSessions);
    
    for (const session of sessionsToRevoke) {
      await session.revoke('concurrent_limit');
    }
    
    console.log(`🔒 Enforced concurrent session limit: revoked ${sessionsToRevoke.length} sessions for user ${userId}`);
    return sessionsToRevoke.length;
  }
  
  return 0;
};

/**
 * Clean up expired sessions
 */
UserSessionSchema.statics.cleanupExpired = async function() {
  const result = await this.deleteMany({
    expiresAt: { $lt: new Date() }
  });
  
  if (result.deletedCount > 0) {
    console.log(`🧹 Cleaned up ${result.deletedCount} expired user sessions`);
  }
  
  return result.deletedCount;
};

/**
 * Revoke sessions by token IDs (for token revocation)
 */
UserSessionSchema.statics.revokeByTokenIds = async function(tokenIds, reason = 'token_revocation') {
  if (!Array.isArray(tokenIds) || tokenIds.length === 0) {
    return 0;
  }
  
  const result = await this.updateMany(
    { tokenId: { $in: tokenIds }, revoked: false },
    { 
      revoked: true, 
      revokedAt: new Date(),
      revocationReason: reason
    }
  );
  
  console.log(`🔒 Revoked ${result.modifiedCount} sessions by token IDs (reason: ${reason})`);
  return result.modifiedCount;
};

module.exports = mongoose.model('UserSession', UserSessionSchema);




