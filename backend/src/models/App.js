const mongoose = require('mongoose');
const mongoosePaginate = require('mongoose-paginate-v2');

const AppSchema = new mongoose.Schema({
  name: { 
    type: String, 
    required: [true, 'App name is required'],
    trim: true,
    minlength: [2, 'App name must be at least 2 characters'],
    maxlength: [50, 'App name cannot exceed 50 characters']
  },
  description: {
    type: String,
    trim: true,
    maxlength: [200, 'Description cannot exceed 200 characters']
  },
  iconUrl: { 
    type: String,
    validate: {
      validator: function(v) {
        // Allow empty values or valid URLs
        return !v || /^https?:\/\/.+/.test(v);
      },
      message: 'Icon URL must be a valid HTTP/HTTPS URL'
    }
  },
  appUrl: { 
    type: String, 
    required: [true, 'App URL is required'],
    match: [/^https?:\/\/.+/, 'App URL must be a valid HTTP/HTTPS URL']
  },
  ssoEnabled: {
    type: Boolean,
    default: true
  },
  ssoCallbackUrl: {
    type: String,
    match: [/^https?:\/\/.+/, 'SSO callback URL must be a valid HTTP/HTTPS URL']
  },
  ssoRedirectUrl: {
    type: String,
    match: [/^https?:\/\/.+/, 'SSO redirect URL must be a valid HTTP/HTTPS URL']
  },
  ssoLogoutUrl: {
    type: String,
    match: [/^https?:\/\/.+/, 'SSO logout URL must be a valid HTTP/HTTPS URL']
  },
  rolesAllowed: [{ 
    type: String, 
    enum: ['admin', 'employee'],
    required: true
  }],
  category: {
    type: String,
    enum: ['productivity', 'communication', 'development', 'analytics', 'other'],
    default: 'other'
  },
  isActive: {
    type: Boolean,
    default: true
  },
  sortOrder: {
    type: Number,
    default: 0
  },
  metadata: {
    type: Map,
    of: mongoose.Schema.Types.Mixed,
    default: {}
  },
  // SSO Integration fields
  integrationGenerated: {
    type: Boolean,
    default: false
  },
  integrationPath: {
    type: String
  },
  clientId: {
    type: String
  },
  clientSecret: {
    type: String
  },
  integrationError: {
    type: String
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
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

// Indexes for better query performance
AppSchema.index({ name: 1 });
AppSchema.index({ category: 1 });
AppSchema.index({ isActive: 1 });
AppSchema.index({ rolesAllowed: 1 });
AppSchema.index({ sortOrder: 1 });
AppSchema.index({ createdBy: 1 });
AppSchema.index({ createdAt: -1 });

// Pre-save middleware to update updatedAt
AppSchema.pre('save', function (next) {
  this.updatedAt = Date.now();
  next();
});

// Static method to find apps by role
AppSchema.statics.findByRole = function(role) {
  return this.find({ 
    rolesAllowed: role, 
    isActive: true 
  }).sort({ sortOrder: 1, name: 1 });
};

// Static method to find active apps
AppSchema.statics.findActiveApps = function() {
  return this.find({ isActive: true }).sort({ sortOrder: 1, name: 1 });
};

// Add pagination plugin
AppSchema.plugin(mongoosePaginate);

module.exports = mongoose.model('App', AppSchema);