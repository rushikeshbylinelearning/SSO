const mongoose = require('mongoose');
const crypto = require('crypto');

/**
 * Session Model for Secure Auto-Login
 * 
 * Replaces insecure password-in-token approach with secure server-side sessions.
 * Sessions are short-lived and can be revoked immediately.
 */
const SessionSchema = new mongoose.Schema({
  // Session identifier (exposed to clients)
  sessionId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  
  // User and app references
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  app: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'App',
    required: true,
    index: true
  },
  
  // Encrypted credentials (stored server-side, never in tokens)
  encryptedCredentials: {
    type: String,
    required: true
  },
  
  // Session metadata
  deviceInfo: {
    userAgent: String,
    ipAddress: String
  },
  
  // Expiration
  expiresAt: {
    type: Date,
    required: true,
    index: true,
    expires: 0 // MongoDB TTL index - auto-delete expired sessions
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
  
  // Usage tracking
  used: {
    type: Boolean,
    default: false
  },
  usedAt: {
    type: Date,
    default: null
  },
  
  // Creation metadata
  createdAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Indexes for performance
SessionSchema.index({ user: 1, app: 1, revoked: 1 });
SessionSchema.index({ sessionId: 1, revoked: 1 });
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Generate a secure session ID
 */
SessionSchema.statics.generateSessionId = function() {
  return crypto.randomBytes(32).toString('hex');
};

/**
 * Create a new session for auto-login
 * @param {Object} user - User object
 * @param {Object} app - App object
 * @param {Object} credentials - { username, password, additionalData }
 * @param {Object} deviceInfo - { userAgent, ipAddress }
 * @param {Number} ttlMinutes - Time to live in minutes (default: 5)
 * @returns {Promise<Session>}
 */
SessionSchema.statics.createSession = async function(user, app, credentials, deviceInfo = {}, ttlMinutes = 5) {
  const encryptionService = require('../utils/encryption');
  
  // Encrypt credentials
  const credentialsJson = JSON.stringify({
    username: credentials.username,
    password: credentials.password,
    additionalData: credentials.additionalData || null
  });
  const encryptedCredentials = encryptionService.encrypt(credentialsJson);
  
  // Generate session ID
  const sessionId = this.generateSessionId();
  
  // Calculate expiration
  const expiresAt = new Date(Date.now() + (ttlMinutes * 60 * 1000));
  
  // Create session
  const session = new this({
    sessionId,
    user: user._id || user.id,
    app: app._id || app.id,
    encryptedCredentials,
    deviceInfo,
    expiresAt
  });
  
  await session.save();
  
  console.log(`✅ Secure session created: ${sessionId.substring(0, 8)}... (expires in ${ttlMinutes} minutes)`);
  
  return session;
};

/**
 * Retrieve and decrypt credentials from session
 * @param {String} sessionId - Session identifier
 * @returns {Promise<Object>} - { username, password, additionalData }
 */
SessionSchema.methods.getCredentials = function() {
  if (this.revoked) {
    throw new Error('Session has been revoked');
  }
  
  if (this.expiresAt < new Date()) {
    throw new Error('Session has expired');
  }
  
  const encryptionService = require('../utils/encryption');
  const decryptedJson = encryptionService.decrypt(this.encryptedCredentials);
  return JSON.parse(decryptedJson);
};

/**
 * Mark session as used
 */
SessionSchema.methods.markAsUsed = async function() {
  this.used = true;
  this.usedAt = new Date();
  await this.save();
};

/**
 * Revoke session
 */
SessionSchema.methods.revoke = async function() {
  this.revoked = true;
  this.revokedAt = new Date();
  await this.save();
};

/**
 * Revoke all sessions for a user
 */
SessionSchema.statics.revokeUserSessions = async function(userId) {
  const result = await this.updateMany(
    { user: userId, revoked: false },
    { 
      revoked: true, 
      revokedAt: new Date() 
    }
  );
  
  console.log(`✅ Revoked ${result.modifiedCount} sessions for user ${userId}`);
  return result.modifiedCount;
};

/**
 * Revoke all sessions for a user-app combination
 */
SessionSchema.statics.revokeUserAppSessions = async function(userId, appId) {
  const result = await this.updateMany(
    { user: userId, app: appId, revoked: false },
    { 
      revoked: true, 
      revokedAt: new Date() 
    }
  );
  
  console.log(`✅ Revoked ${result.modifiedCount} sessions for user ${userId} and app ${appId}`);
  return result.modifiedCount;
};

/**
 * Clean up expired sessions (manual cleanup if TTL doesn't work)
 */
SessionSchema.statics.cleanupExpired = async function() {
  const result = await this.deleteMany({
    expiresAt: { $lt: new Date() }
  });
  
  if (result.deletedCount > 0) {
    console.log(`🧹 Cleaned up ${result.deletedCount} expired sessions`);
  }
  
  return result.deletedCount;
};

module.exports = mongoose.model('Session', SessionSchema);




