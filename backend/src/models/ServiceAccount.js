const mongoose = require('mongoose');
const crypto = require('crypto');

/**
 * Service Account Model
 * 
 * Represents service accounts for service-to-service authentication
 * Uses OAuth 2.0 Client Credentials flow
 */
const ServiceAccountSchema = new mongoose.Schema({
  // Service account identifier
  accountId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  
  // Service account name
  name: {
    type: String,
    required: true
  },
  
  // Description
  description: {
    type: String,
    default: ''
  },
  
  // OAuth client reference (uses OAuth 2.0 Client Credentials flow)
  oauthClient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'OAuthClient',
    required: true
  },
  
  // Scoped permissions (what this service can do)
  scopes: [{
    type: String
  }],
  
  // IP allowlist (optional - restricts which IPs can use this account)
  allowedIPs: [{
    type: String,
    validate: {
      validator: function(v) {
        // Validate IP address or CIDR notation
        if (!v) return true;
        const ipRegex = /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/;
        return ipRegex.test(v);
      },
      message: 'Invalid IP address or CIDR notation'
    }
  }],
  
  // IP denylist (optional - blocks specific IPs)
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
  
  // Last used timestamp
  lastUsed: {
    type: Date,
    default: null
  },
  
  // Last used IP address
  lastUsedIP: {
    type: String,
    default: null
  },
  
  // Usage statistics
  usageCount: {
    type: Number,
    default: 0
  },
  
  // Metadata
  isActive: {
    type: Boolean,
    default: true,
    index: true
  },
  
  createdAt: {
    type: Date,
    default: Date.now
  },
  
  updatedAt: {
    type: Date,
    default: Date.now
  },
  
  // Created by (admin user)
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true
});

// Indexes
ServiceAccountSchema.index({ accountId: 1, isActive: 1 });
ServiceAccountSchema.index({ oauthClient: 1 });

// Pre-save middleware
ServiceAccountSchema.pre('save', function (next) {
  this.updatedAt = Date.now();
  next();
});

// Instance method to validate IP address
ServiceAccountSchema.methods.validateIP = function(ipAddress) {
  if (!ipAddress) {
    return { allowed: false, reason: 'IP address not provided' };
  }
  
  // Check denylist first
  if (this.deniedIPs && this.deniedIPs.length > 0) {
    for (const deniedIP of this.deniedIPs) {
      if (this.matchesIP(ipAddress, deniedIP)) {
        return { allowed: false, reason: 'IP address is in denylist' };
      }
    }
  }
  
  // Check allowlist (if configured)
  if (this.allowedIPs && this.allowedIPs.length > 0) {
    let allowed = false;
    for (const allowedIP of this.allowedIPs) {
      if (this.matchesIP(ipAddress, allowedIP)) {
        allowed = true;
        break;
      }
    }
    if (!allowed) {
      return { allowed: false, reason: 'IP address not in allowlist' };
    }
  }
  
  return { allowed: true };
};

// Helper method to check if IP matches pattern (supports CIDR)
ServiceAccountSchema.methods.matchesIP = function(ip, pattern) {
  if (ip === pattern) {
    return true;
  }
  
  // Check CIDR notation
  if (pattern.includes('/')) {
    const [network, prefixLength] = pattern.split('/');
    const ipNum = this.ipToNumber(ip);
    const networkNum = this.ipToNumber(network);
    const mask = (0xFFFFFFFF << (32 - parseInt(prefixLength))) >>> 0;
    
    return (ipNum & mask) === (networkNum & mask);
  }
  
  return false;
};

// Helper method to convert IP to number
ServiceAccountSchema.methods.ipToNumber = function(ip) {
  const parts = ip.split('.').map(Number);
  return (parts[0] << 24) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
};

// Instance method to record usage
ServiceAccountSchema.methods.recordUsage = async function(ipAddress) {
  this.lastUsed = new Date();
  this.lastUsedIP = ipAddress;
  this.usageCount += 1;
  await this.save();
};

// Static method to generate account ID
ServiceAccountSchema.statics.generateAccountId = function() {
  return `svc-${crypto.randomBytes(8).toString('hex')}`;
};

// Static method to create service account
ServiceAccountSchema.statics.createServiceAccount = async function(data) {
  const OAuthClient = require('./OAuthClient');
  
  // Create OAuth client for service account (confidential, client_credentials grant)
  const oauthClient = await OAuthClient.createClient({
    name: `${data.name} (Service Account)`,
    clientType: 'confidential',
    redirectUris: [], // Service accounts don't use redirect URIs
    grantTypes: ['client_credentials'], // Only client credentials flow
    pkceRequired: false,
    allowedScopes: data.scopes || ['service:read', 'service:write'],
    supportsOIDC: false, // Service accounts don't need OIDC
    responseTypes: [], // No response types for client credentials
    app: null
  });
  
  const accountId = data.accountId || this.generateAccountId();
  
  const serviceAccount = new this({
    accountId,
    name: data.name,
    description: data.description || '',
    oauthClient: oauthClient._id,
    scopes: data.scopes || ['service:read', 'service:write'],
    allowedIPs: data.allowedIPs || [],
    deniedIPs: data.deniedIPs || [],
    createdBy: data.createdBy,
    isActive: true
  });
  
  await serviceAccount.save();
  
  // Return service account with client credentials
  const accountObj = serviceAccount.toObject();
  accountObj.clientId = oauthClient.clientId;
  accountObj.clientSecret = oauthClient.clientSecret; // Only shown once
  
  return accountObj;
};

module.exports = mongoose.model('ServiceAccount', ServiceAccountSchema);



