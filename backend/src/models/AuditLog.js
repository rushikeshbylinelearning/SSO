const mongoose = require('mongoose');

const AuditLogSchema = new mongoose.Schema({
  timestamp: {
    type: Date,
    default: Date.now,
    required: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  action: {
    type: String,
    required: true,
    enum: [
      'USER_LOGIN',
      'USER_LOGOUT',
      'USER_REGISTER',
      'USER_UPDATE',
      'USER_DELETE',
      'USER_ACTIVATE',
      'USER_DEACTIVATE',
      'CREATE_APP',
      'UPDATE_APP',
      'DELETE_APP',
      'APP_ACTIVATE',
      'APP_DEACTIVATE',
      'PASSWORD_CHANGE',
      'PROFILE_UPDATE',
      'SSO_LOGIN',
      'SSO_LOGOUT',
      'TOKEN_REFRESH',
      'TOKEN_VALIDATE',
      'ADMIN_ACTION'
    ]
  },
  target: {
    type: {
      type: String,
      required: true,
      enum: ['user', 'app', 'system', 'auth']
    },
    id: {
      type: String,
      required: true
    }
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  ipAddress: {
    type: String,
    required: true
  },
  userAgent: {
    type: String
  },
  sessionId: {
    type: String
  },
  success: {
    type: Boolean,
    default: true
  },
  errorMessage: {
    type: String
  }
}, {
  timestamps: true
});

// Indexes for better query performance
AuditLogSchema.index({ timestamp: -1 });
AuditLogSchema.index({ userId: 1, timestamp: -1 });
AuditLogSchema.index({ action: 1, timestamp: -1 });
AuditLogSchema.index({ 'target.type': 1, 'target.id': 1 });
AuditLogSchema.index({ ipAddress: 1 });
AuditLogSchema.index({ success: 1, timestamp: -1 });

// Compound indexes for common queries
AuditLogSchema.index({ userId: 1, action: 1, timestamp: -1 });
AuditLogSchema.index({ 'target.type': 1, action: 1, timestamp: -1 });

// Static method to create audit log entry
AuditLogSchema.statics.createLog = async function(logData) {
  try {
    const auditLog = new this(logData);
    return await auditLog.save();
  } catch (error) {
    console.error('Error creating audit log:', error);
    // Don't throw error to avoid breaking the main flow
    return null;
  }
};

// Static method to get audit logs for a user
AuditLogSchema.statics.getUserLogs = function(userId, limit = 50, skip = 0) {
  return this.find({ userId })
    .sort({ timestamp: -1 })
    .limit(limit)
    .skip(skip)
    .populate('userId', 'name email employeeId role');
};

// Static method to get audit logs for a specific target
AuditLogSchema.statics.getTargetLogs = function(targetType, targetId, limit = 50, skip = 0) {
  return this.find({ 
    'target.type': targetType, 
    'target.id': targetId 
  })
    .sort({ timestamp: -1 })
    .limit(limit)
    .skip(skip)
    .populate('userId', 'name email employeeId role');
};

// Static method to get recent activity
AuditLogSchema.statics.getRecentActivity = function(hours = 24, limit = 100) {
  const since = new Date(Date.now() - (hours * 60 * 60 * 1000));
  return this.find({ timestamp: { $gte: since } })
    .sort({ timestamp: -1 })
    .limit(limit)
    .populate('userId', 'name email employeeId role');
};

// Static method to get failed login attempts
AuditLogSchema.statics.getFailedLogins = function(hours = 24, limit = 100) {
  const since = new Date(Date.now() - (hours * 60 * 60 * 1000));
  return this.find({ 
    action: 'USER_LOGIN',
    success: false,
    timestamp: { $gte: since }
  })
    .sort({ timestamp: -1 })
    .limit(limit)
    .populate('userId', 'name email employeeId role');
};

// Static method to cleanup old audit logs (for data retention)
AuditLogSchema.statics.cleanup = function(daysToKeep = 90) {
  const cutoffDate = new Date(Date.now() - (daysToKeep * 24 * 60 * 60 * 1000));
  return this.deleteMany({ timestamp: { $lt: cutoffDate } });
};

// Pre-save middleware to ensure required fields
AuditLogSchema.pre('save', function(next) {
  if (!this.timestamp) {
    this.timestamp = new Date();
  }
  next();
});

module.exports = mongoose.model('AuditLog', AuditLogSchema);

