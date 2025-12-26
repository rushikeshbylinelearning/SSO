const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
  employeeId: {
    type: String,
    required: function() {
      // Only require employeeId for new users (not existing ones without it)
      return this.isNew;
    },
    unique: true,
    sparse: true, // Allows multiple null values
    trim: true,
    uppercase: true,
    match: [/^[A-Z0-9]+$/, 'Employee ID must contain only uppercase letters and numbers']
  },
  name: { 
    type: String, 
    required: [true, 'Name is required'],
    trim: true,
    minlength: [2, 'Name must be at least 2 characters'],
    maxlength: [50, 'Name cannot exceed 50 characters']
  },
  email: { 
    type: String, 
    required: [true, 'Email is required'], 
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please enter a valid email']
  },
  passwordHash: { 
    type: String, 
    required: [true, 'Password is required'],
    minlength: [6, 'Password must be at least 6 characters']
  },
  role: { 
    type: String, 
    enum: ['admin', 'employee'], 
    default: 'employee' 
  },
  avatar: {
    type: String,
    default: null
  },
  department: {
    type: String,
    trim: true,
    maxlength: [50, 'Department name cannot exceed 50 characters']
  },
  position: {
    type: String,
    trim: true,
    maxlength: [50, 'Position cannot exceed 50 characters']
  },
  lastLogin: {
    type: Date,
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  // Brute-force protection fields
  failedLoginAttempts: {
    type: Number,
    default: 0
  },
  lockUntil: {
    type: Date,
    default: null
  },
  // MFA fields (for Phase 2)
  mfaEnabled: {
    type: Boolean,
    default: false
  },
  mfaSecret: {
    type: String,
    default: null,
    select: false // Never return in queries unless explicitly requested
  },
  backupCodes: [{
    code: String, // Hashed
    used: Boolean,
    usedAt: Date
  }],
  // Password history (for Phase 2)
  passwordHistory: [{
    hash: String,
    changedAt: Date
  }],
  passwordChangedAt: {
    type: Date,
    default: Date.now
  },
  
  // PHASE 6: Conditional Access - IP allow/deny lists
  allowedIPs: [{
    type: String,
    validate: {
      validator: function(v) {
        if (!v) return true;
        const ipRegex = /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/;
        return ipRegex.test(v);
      },
      message: 'Invalid IP address or CIDR notation'
    }
  }],
  
  deniedIPs: [{
    type: String,
    validate: {
      validator: function(v) {
        if (!v) return true;
        const ipRegex = /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/;
        return ipRegex.test(v);
      },
      message: 'Invalid IP address or CIDR notation'
    }
  }],
  
  // PHASE 6: Device fingerprinting - trusted devices
  trustedDevices: [{
    deviceFingerprint: {
      type: String,
      required: true
    },
    deviceInfo: {
      userAgent: String,
      ipAddress: String,
      browser: String,
      os: String,
      deviceType: String
    },
    trustedAt: {
      type: Date,
      default: Date.now
    },
    lastUsed: {
      type: Date,
      default: Date.now
    }
  }],
  
  // PHASE 6: Step-up MFA settings
  stepUpMFAEnabled: {
    type: Boolean,
    default: false
  },
  
  stepUpMFATriggers: {
    sensitiveActions: {
      type: Boolean,
      default: true
    },
    newDevice: {
      type: Boolean,
      default: true
    },
    newLocation: {
      type: Boolean,
      default: true
    },
    afterHours: {
      type: Boolean,
      default: false
    }
  },
  
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Index for better query performance (employeeId and email already have unique indexes)
UserSchema.index({ role: 1 });
UserSchema.index({ isActive: 1 });
UserSchema.index({ lockUntil: 1 });
UserSchema.index({ email: 1, lockUntil: 1 });

// Pre-save middleware for password hashing
UserSchema.pre('save', async function (next) {
  if (!this.isModified('passwordHash')) return next();
  
  try {
    const salt = await bcrypt.genSalt(12);
    this.passwordHash = await bcrypt.hash(this.passwordHash, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Pre-save middleware to update updatedAt
UserSchema.pre('save', function (next) {
  this.updatedAt = Date.now();
  next();
});

// Instance method to compare passwords
UserSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.passwordHash);
};

// Instance method to check if account is locked
UserSchema.methods.isLocked = function() {
  return !!(this.lockUntil && this.lockUntil > Date.now());
};

// Instance method to handle failed login attempt
UserSchema.methods.handleFailedLogin = async function() {
  // If lock has expired, reset attempts
  if (this.lockUntil && this.lockUntil < Date.now()) {
    this.failedLoginAttempts = 0;
    this.lockUntil = null;
  }
  
  // Increment failed attempts
  this.failedLoginAttempts += 1;
  
  // Lock account after 5 failed attempts
  const MAX_FAILED_ATTEMPTS = 5;
  const LOCK_DURATION_MINUTES = 30;
  
  if (this.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
    this.lockUntil = new Date(Date.now() + (LOCK_DURATION_MINUTES * 60 * 1000));
    console.log(`🔒 Account locked for user ${this.email} until ${this.lockUntil.toISOString()}`);
  }
  
  await this.save();
  return this.isLocked();
};

// Instance method to reset failed login attempts (on successful login)
UserSchema.methods.resetFailedLoginAttempts = async function() {
  if (this.failedLoginAttempts > 0 || this.lockUntil) {
    this.failedLoginAttempts = 0;
    this.lockUntil = null;
    await this.save();
  }
};

// Instance method to get public profile
UserSchema.methods.getPublicProfile = function() {
  return {
    _id: this._id,
    employeeId: this.employeeId,
    name: this.name,
    email: this.email,
    role: this.role,
    avatar: this.avatar,
    department: this.department,
    position: this.position,
    lastLogin: this.lastLogin,
    isActive: this.isActive,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt
  };
};

// Static method to find active users
UserSchema.statics.findActiveUsers = function() {
  return this.find({ isActive: true });
};

module.exports = mongoose.model('User', UserSchema);