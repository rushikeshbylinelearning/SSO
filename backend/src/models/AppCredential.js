const mongoose = require('mongoose');
const encryptionService = require('../utils/encryption');

const AppCredentialSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  app: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'App',
    required: true
  },
  // Encrypted credentials
  encryptedUsername: {
    type: String,
    required: true
  },
  encryptedPassword: {
    type: String,
    required: true
  },
  // Optional additional fields for specific apps
  encryptedAdditionalData: {
    type: String,
    default: null
  },
  // Metadata
  isActive: {
    type: Boolean,
    default: true
  },
  lastUsed: {
    type: Date,
    default: null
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
AppCredentialSchema.index({ user: 1, app: 1 }, { unique: true });
AppCredentialSchema.index({ user: 1, isActive: 1 });
AppCredentialSchema.index({ app: 1, isActive: 1 });
AppCredentialSchema.index({ lastUsed: -1 });

// Pre-save middleware to update updatedAt
AppCredentialSchema.pre('save', function (next) {
  this.updatedAt = Date.now();
  next();
});

// Instance methods for credential management
AppCredentialSchema.methods.getDecryptedUsername = function() {
  try {
    return encryptionService.decrypt(this.encryptedUsername);
  } catch (error) {
    console.error('Failed to decrypt username for credential:', this._id);
    console.error('Decryption error details:', error.message);
    throw new Error('Failed to decrypt username - credentials may be corrupted or encrypted with a different key');
  }
};

AppCredentialSchema.methods.getDecryptedPassword = function() {
  try {
    return encryptionService.decrypt(this.encryptedPassword);
  } catch (error) {
    console.error('Failed to decrypt password for credential:', this._id);
    console.error('Decryption error details:', error.message);
    throw new Error('Failed to decrypt password - credentials may be corrupted or encrypted with a different key');
  }
};

AppCredentialSchema.methods.getDecryptedAdditionalData = function() {
  try {
    if (!this.encryptedAdditionalData) {
      return null;
    }
    return JSON.parse(encryptionService.decrypt(this.encryptedAdditionalData));
  } catch (error) {
    console.error('Failed to decrypt additional data for credential:', this._id);
    return null;
  }
};

AppCredentialSchema.methods.getDecryptedCredentials = function() {
  try {
    const credentials = {
      username: this.getDecryptedUsername(),
      password: this.getDecryptedPassword(),
      additionalData: this.getDecryptedAdditionalData()
    };
    
    // Update last used timestamp (non-blocking)
    this.lastUsed = new Date();
    this.save().catch(error => {
      if (error.message.includes("Can't save() the same doc multiple times in parallel")) {
        console.log('⚠️ Concurrent save detected in AppCredential, skipping lastUsed update');
      } else {
        console.error('Failed to update last used timestamp:', error);
      }
    });
    
    return credentials;
  } catch (error) {
    console.error('Failed to get decrypted credentials:', error);
    throw new Error('Failed to retrieve credentials');
  }
};

// Static methods
AppCredentialSchema.statics.createCredential = async function(userId, appId, credentials, createdBy) {
  try {
    // Check if credential already exists (including inactive ones due to unique index)
    const existingCredential = await this.findOne({ user: userId, app: appId });
    if (existingCredential) {
      // If credential exists but is inactive, reactivate and update it
      if (!existingCredential.isActive) {
        console.log(`🔄 Reactivating and updating existing credential for user ${userId} and app ${appId}`);
        existingCredential.isActive = true;
        existingCredential.encryptedUsername = encryptionService.encrypt(credentials.username);
        existingCredential.encryptedPassword = encryptionService.encrypt(credentials.password);
        existingCredential.encryptedAdditionalData = credentials.additionalData 
          ? encryptionService.encrypt(JSON.stringify(credentials.additionalData))
          : null;
        existingCredential.createdBy = createdBy;
        existingCredential.updatedAt = new Date();
        await existingCredential.save();
        console.log(`✅ App credential reactivated and updated for user ${userId} and app ${appId}`);
        return existingCredential;
      }
      // If credential exists and is active, throw error
      throw new Error('Credential already exists for this user and app');
    }

    // Encrypt credentials
    const encryptedUsername = encryptionService.encrypt(credentials.username);
    const encryptedPassword = encryptionService.encrypt(credentials.password);
    const encryptedAdditionalData = credentials.additionalData 
      ? encryptionService.encrypt(JSON.stringify(credentials.additionalData))
      : null;

    // Create new credential document
    const credential = new this({
      user: userId,
      app: appId,
      encryptedUsername,
      encryptedPassword,
      encryptedAdditionalData,
      createdBy,
      isActive: true
    });

    await credential.save();
    console.log(`✅ App credential created for user ${userId} and app ${appId}`);
    return credential;
  } catch (error) {
    // Re-throw our custom error
    if (error.message === 'Credential already exists for this user and app') {
      throw error;
    }
    // Handle MongoDB duplicate key error
    if (error.code === 11000 || error.name === 'MongoServerError' || (error.message && error.message.includes('duplicate key'))) {
      console.error(`⚠️ Duplicate key error detected for user ${userId} and app ${appId}`);
      throw new Error('Credential already exists for this user and app');
    }
    console.error('Failed to create app credential:', error);
    throw error;
  }
};

AppCredentialSchema.statics.updateCredential = async function(credentialId, credentials, updatedBy) {
  try {
    const credential = await this.findById(credentialId);
    if (!credential) {
      throw new Error('Credential not found');
    }

    // Encrypt new credentials
    credential.encryptedUsername = encryptionService.encrypt(credentials.username);
    credential.encryptedPassword = encryptionService.encrypt(credentials.password);
    credential.encryptedAdditionalData = credentials.additionalData 
      ? encryptionService.encrypt(JSON.stringify(credentials.additionalData))
      : null;

    await credential.save();
    console.log(`✅ App credential updated for credential ${credentialId}`);
    return credential;
  } catch (error) {
    console.error('Failed to update app credential:', error);
    throw error;
  }
};

AppCredentialSchema.statics.getUserCredentials = async function(userId) {
  try {
    const credentials = await this.find({ user: userId, isActive: true })
      .populate('app', 'name appUrl iconUrl category')
      .populate('user', 'name email')
      .sort({ lastUsed: -1, createdAt: -1 });

    // Filter out credentials where the app has been deleted
    const validCredentials = credentials.filter(cred => cred.app !== null);
    
    // Log orphaned credentials for cleanup
    const orphanedCredentials = credentials.filter(cred => cred.app === null);
    if (orphanedCredentials.length > 0) {
      console.warn(`⚠️ Found ${orphanedCredentials.length} orphaned credentials for user ${userId}`);
      orphanedCredentials.forEach(cred => {
        console.warn(`  - Orphaned credential ${cred._id} references deleted app`);
      });
    }

    return validCredentials;
  } catch (error) {
    console.error('Failed to get user credentials:', error);
    throw error;
  }
};

AppCredentialSchema.statics.getAppCredentials = async function(appId) {
  try {
    const credentials = await this.find({ app: appId, isActive: true })
      .populate('user', 'name email employeeId')
      .populate('app', 'name appUrl')
      .sort({ lastUsed: -1, createdAt: -1 });

    return credentials;
  } catch (error) {
    console.error('Failed to get app credentials:', error);
    throw error;
  }
};

AppCredentialSchema.statics.getUserAppCredential = async function(userId, appId) {
  try {
    const credential = await this.findOne({ user: userId, app: appId, isActive: true })
      .populate('app', 'name appUrl ssoCallbackUrl ssoRedirectUrl')
      .populate('user', 'name email employeeId');

    return credential;
  } catch (error) {
    console.error('Failed to get user app credential:', error);
    throw error;
  }
};

// Cleanup method to remove orphaned credentials
AppCredentialSchema.statics.cleanupOrphanedCredentials = async function() {
  try {
    console.log('🧹 Starting cleanup of orphaned credentials...');
    
    // Find all credentials
    const allCredentials = await this.find({ isActive: true });
    const orphanedCredentials = [];
    
    for (const cred of allCredentials) {
      // Check if the referenced app still exists
      const App = require('./App');
      const appExists = await App.findById(cred.app);
      
      if (!appExists) {
        orphanedCredentials.push(cred._id);
      }
    }
    
    if (orphanedCredentials.length > 0) {
      console.log(`🗑️ Found ${orphanedCredentials.length} orphaned credentials to clean up`);
      
      // Deactivate orphaned credentials instead of deleting them (for audit trail)
      const result = await this.updateMany(
        { _id: { $in: orphanedCredentials } },
        { isActive: false, updatedAt: new Date() }
      );
      
      console.log(`✅ Cleaned up ${result.modifiedCount} orphaned credentials`);
      return result.modifiedCount;
    } else {
      console.log('✅ No orphaned credentials found');
      return 0;
    }
  } catch (error) {
    console.error('Failed to cleanup orphaned credentials:', error);
    throw error;
  }
};

module.exports = mongoose.model('AppCredential', AppCredentialSchema);
