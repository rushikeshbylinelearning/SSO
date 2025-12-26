const mongoose = require('mongoose');
const crypto = require('crypto');

/**
 * OAuth 2.0 Client Model
 * 
 * Represents registered OAuth 2.0 / OpenID Connect clients
 * Supports both confidential (with client_secret) and public (PKCE) clients
 */
const OAuthClientSchema = new mongoose.Schema({
  // Client identifier
  clientId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  
  // Client secret (for confidential clients only)
  clientSecret: {
    type: String,
    required: false, // Not required for public clients
    select: false // Never return in queries unless explicitly requested
  },
  
  // Client secret hash (for verification)
  clientSecretHash: {
    type: String,
    required: false,
    select: false
  },
  
  // Client name
  name: {
    type: String,
    required: true
  },
  
  // Client type
  clientType: {
    type: String,
    enum: ['confidential', 'public'],
    default: 'confidential',
    required: true
  },
  
  // Redirect URIs (whitelist)
  redirectUris: [{
    type: String,
    required: true,
    trim: true
  }],
  
  // Allowed grant types
  grantTypes: [{
    type: String,
    enum: ['authorization_code', 'client_credentials'],
    default: ['authorization_code']
  }],
  
  // PKCE support (required for public clients)
  pkceRequired: {
    type: Boolean,
    default: false // true for public clients
  },
  
  // Scopes this client can request
  allowedScopes: [{
    type: String
  }],
  
  // OpenID Connect support
  supportsOIDC: {
    type: Boolean,
    default: true
  },
  
  // OIDC Backchannel Logout support
  backchannelLogoutUri: {
    type: String,
    default: null,
    validate: {
      validator: function(v) {
        return !v || /^https?:\/\/.+/.test(v);
      },
      message: 'Backchannel logout URI must be a valid HTTP/HTTPS URL'
    }
  },
  
  // Response types allowed
  responseTypes: [{
    type: String,
    enum: ['code', 'id_token', 'token'],
    default: ['code']
  }],
  
  // Application reference (if linked to App model)
  app: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'App',
    default: null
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
  
  // Last used timestamp
  lastUsed: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

// Indexes
OAuthClientSchema.index({ clientId: 1, isActive: 1 });
OAuthClientSchema.index({ app: 1 });

// Pre-save middleware
OAuthClientSchema.pre('save', async function (next) {
  // Hash client secret if provided
  if (this.isModified('clientSecret') && this.clientSecret) {
    const bcrypt = require('bcryptjs');
    const salt = await bcrypt.genSalt(12);
    this.clientSecretHash = await bcrypt.hash(this.clientSecret, salt);
    // Clear plaintext secret
    this.clientSecret = undefined;
  }
  
  // Public clients must use PKCE
  if (this.clientType === 'public' && !this.pkceRequired) {
    this.pkceRequired = true;
  }
  
  // Public clients cannot have client_secret
  if (this.clientType === 'public' && this.clientSecretHash) {
    throw new Error('Public clients cannot have a client_secret');
  }
  
  this.updatedAt = Date.now();
  next();
});

// Instance method to verify client secret
OAuthClientSchema.methods.verifySecret = async function(secret) {
  if (!this.clientSecretHash) {
    return false; // No secret set
  }
  
  const bcrypt = require('bcryptjs');
  return bcrypt.compare(secret, this.clientSecretHash);
};

// Instance method to validate redirect URI
OAuthClientSchema.methods.validateRedirectUri = function(uri) {
  if (!uri) {
    return false;
  }
  
  // Exact match or wildcard subdomain match
  return this.redirectUris.some(allowedUri => {
    // Exact match
    if (allowedUri === uri) {
      return true;
    }
    
    // Wildcard subdomain match (e.g., https://*.example.com/callback)
    if (allowedUri.includes('*')) {
      const pattern = allowedUri.replace(/\*/g, '[^.]+');
      const regex = new RegExp(`^${pattern}$`);
      return regex.test(uri);
    }
    
    return false;
  });
};

// Instance method to validate scope
OAuthClientSchema.methods.validateScope = function(requestedScopes) {
  if (!requestedScopes || requestedScopes.length === 0) {
    return { valid: true, scopes: [] };
  }
  
  const requested = Array.isArray(requestedScopes) ? requestedScopes : requestedScopes.split(' ');
  const allowed = this.allowedScopes.length > 0 ? this.allowedScopes : ['openid', 'profile', 'email'];
  
  const validScopes = requested.filter(scope => allowed.includes(scope));
  const invalidScopes = requested.filter(scope => !allowed.includes(scope));
  
  return {
    valid: invalidScopes.length === 0,
    scopes: validScopes,
    invalid: invalidScopes
  };
};

// Static method to generate client ID
OAuthClientSchema.statics.generateClientId = function() {
  return crypto.randomBytes(16).toString('hex');
};

// Static method to generate client secret
OAuthClientSchema.statics.generateClientSecret = function() {
  return crypto.randomBytes(32).toString('base64url');
};

// Static method to create OAuth client
OAuthClientSchema.statics.createClient = async function(data) {
  const clientId = data.clientId || this.generateClientId();
  const clientSecret = data.clientSecret || (data.clientType === 'confidential' ? this.generateClientSecret() : null);
  
  const client = new this({
    clientId,
    clientSecret, // Will be hashed in pre-save
    name: data.name,
    clientType: data.clientType || 'confidential',
    redirectUris: data.redirectUris || [],
    grantTypes: data.grantTypes || ['authorization_code'],
    pkceRequired: data.pkceRequired || (data.clientType === 'public'),
    allowedScopes: data.allowedScopes || ['openid', 'profile', 'email'],
    supportsOIDC: data.supportsOIDC !== false,
    responseTypes: data.responseTypes || ['code'],
    app: data.app || null,
    isActive: true
  });
  
  await client.save();
  
  // Return client with secret (only on creation)
  const clientObj = client.toObject();
  if (clientSecret) {
    clientObj.clientSecret = clientSecret; // Return plaintext secret only once
  }
  
  return clientObj;
};

module.exports = mongoose.model('OAuthClient', OAuthClientSchema);

