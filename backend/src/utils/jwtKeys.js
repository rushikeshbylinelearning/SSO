const NodeRSA = require('node-rsa');
const fs = require('fs');
const path = require('path');
const { importSPKI, exportJWK } = require('jose');

class JWTKeyManager {
  constructor() {
    this.keys = new Map(); // Map of keyId -> { privateKey, publicKey, createdAt, isActive }
    this.keysPath = path.join(__dirname, '../../keys');
    this.maxKeys = 5; // Maximum number of keys to keep
    this.keyValidityDays = 90; // Keys are valid for 90 days
    
    // This is now a synchronous operation to ensure keys are ready before the server starts using them.
    try {
      this.initializeKeys();
    } catch (error) {
      console.error('FATAL: Could not initialize JWTKeyManager. The application cannot start securely.');
      console.error(error);
      process.exit(1); // Exit if keys can't be set up.
    }
  }

  initializeKeys() {
    console.log('🔄 Initializing JWT Key Manager...');
    // Create keys directory if it doesn't exist
    if (!fs.existsSync(this.keysPath)) {
      try {
        fs.mkdirSync(this.keysPath, { recursive: true });
        console.log(`✅ Created keys directory at: ${this.keysPath}`);
      } catch (error) {
        console.error(`❌ Failed to create keys directory at: ${this.keysPath}`);
        throw error; // Throw to be caught by constructor
      }
    }

    // Scan for existing private key files
    this.loadExistingKeys();
    
    // If no valid keys were loaded, generate a new one.
    if (this.keys.size === 0) {
      console.log('🤔 No existing keys found. Generating a new key pair.');
      this.generateNewKey();
    }
    
    // Final check
    if (this.keys.size === 0) {
      throw new Error('Failed to load or generate any JWT keys.');
    }
    
    console.log(`✅ Successfully loaded ${this.keys.size} JWT key(s).`);
  }

  loadExistingKeys() {
    try {
      const files = fs.readdirSync(this.keysPath);
      const privateKeyFiles = files.filter(file => file.startsWith('private-') && file.endsWith('.pem'));
      
      if (privateKeyFiles.length === 0) {
        console.log('No existing .pem files found in keys directory.');
        return;
      }
      
      console.log(`[KeyManager] Found ${privateKeyFiles.length} private key file(s) on disk`);
      
      // Sort keys by timestamp (newest first) to determine which should be active
      const keysWithTimestamps = [];
      for (const file of privateKeyFiles) {
        const keyId = file.replace('private-', '').replace('.pem', '');
        const publicKeyFile = `public-${keyId}.pem`;
        
        if (files.includes(publicKeyFile)) {
          try {
            const createdAt = this.extractTimestampFromKeyId(keyId);
            keysWithTimestamps.push({ keyId, file, publicKeyFile, createdAt });
          } catch (error) {
            console.warn(`⚠️ Failed to extract timestamp from keyId ${keyId}:`, error.message);
          }
        }
      }
      
      // Sort by creation date (newest first)
      keysWithTimestamps.sort((a, b) => b.createdAt - a.createdAt);
      
      // Load all keys, but only mark the newest one as active
      for (let i = 0; i < keysWithTimestamps.length; i++) {
        const { keyId, file, publicKeyFile } = keysWithTimestamps[i];
        const isNewest = i === 0;
        
        try {
          const privateKeyPath = path.join(this.keysPath, file);
          const publicKeyPath = path.join(this.keysPath, publicKeyFile);
          
          const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
          const publicKey = fs.readFileSync(publicKeyPath, 'utf8');
          
          // Extract creation timestamp from keyId if it contains timestamp
          const createdAt = this.extractTimestampFromKeyId(keyId);
          
          // Check if key is still within validity period (90 days)
          const keyAge = Date.now() - createdAt.getTime();
          const maxKeyAge = this.keyValidityDays * 24 * 60 * 60 * 1000;
          const isExpired = keyAge > maxKeyAge;
          
          if (isExpired) {
            console.log(`⏭️ Skipping expired key ${keyId} (age: ${Math.round(keyAge / (24 * 60 * 60 * 1000))} days)`);
            continue;
          }
          
          this.keys.set(keyId, {
            privateKey,
            publicKey,
            createdAt,
            isActive: isNewest // Only the newest key is active
          });
          
          console.log(`📁 Loaded ${isNewest ? 'active' : 'inactive'} key: ${keyId} (age: ${Math.round(keyAge / (24 * 60 * 60 * 1000))} days)`);
        } catch (error) {
          console.warn(`⚠️ Failed to load key ${keyId}:`, error.message);
        }
      }
      
      console.log(`[KeyManager] Successfully loaded ${this.keys.size} valid key(s) into memory`);
    } catch (error) {
      console.error('Error loading existing keys:', error);
      // Re-throw to ensure the process stops if key loading fails critically
      throw new Error(`Could not read keys directory: ${error.message}`);
    }
  }

  extractTimestampFromKeyId(keyId) {
    // Extract timestamp from keyId format: sso-key-{timestamp}
    const timestampMatch = keyId.match(/sso-key-(\d+)/);
    if (timestampMatch) {
      const timestamp = parseInt(timestampMatch[1]);
      if (isNaN(timestamp) || timestamp <= 0) {
        console.warn(`[KeyManager] Invalid timestamp in keyId ${keyId}, using current time`);
        return new Date();
      }
      const date = new Date(timestamp);
      if (isNaN(date.getTime())) {
        console.warn(`[KeyManager] Invalid date from timestamp ${timestamp} in keyId ${keyId}, using current time`);
        return new Date();
      }
      return date;
    }
    // Fallback to current time for legacy keys
    console.warn(`[KeyManager] Could not extract timestamp from keyId ${keyId}, using current time`);
    return new Date();
  }

  generateNewKey() {
    try {
      const timestamp = Date.now();
      const keyId = `sso-key-${timestamp}`;
      
      console.log(`🔑 Generating new JWT key pair: ${keyId}`);
      
      // Generate new RSA key pair
      const key = new NodeRSA({ b: 2048 });
      
      // Export keys in PEM format
      const privateKey = key.exportKey('private');
      const publicKey = key.exportKey('public');
      
      // Save keys to files
      const privateKeyPath = path.join(this.keysPath, `private-${keyId}.pem`);
      const publicKeyPath = path.join(this.keysPath, `public-${keyId}.pem`);
      
      fs.writeFileSync(privateKeyPath, privateKey);
      fs.writeFileSync(publicKeyPath, publicKey);
      
      // Store in memory
      this.keys.set(keyId, {
        privateKey,
        publicKey,
        createdAt: new Date(),
        isActive: true
      });
      
      // Clean up old keys
      this.cleanupOldKeys();
      
      console.log(`✅ Generated and saved new JWT key pair: ${keyId}`);
      console.log(`📁 Keys saved to: ${this.keysPath}`);
      
      return keyId;
    } catch (error) {
      console.error('Error generating new key:', error);
      throw new Error('Failed to generate JWT keys');
    }
  }

  cleanupOldKeys() {
    // Sort keys by creation date (newest first)
    const sortedKeys = Array.from(this.keys.entries())
      .sort(([,a], [,b]) => b.createdAt - a.createdAt);
    
    // Keep only the most recent keys
    if (sortedKeys.length > this.maxKeys) {
      const keysToRemove = sortedKeys.slice(this.maxKeys);
      
      for (const [keyId] of keysToRemove) {
        this.deactivateKey(keyId);
      }
    }
    
    // Remove expired keys from filesystem
    this.removeExpiredKeys();
  }

  deactivateKey(keyId) {
    const key = this.keys.get(keyId);
    if (key) {
      key.isActive = false;
      console.log(`🔒 Deactivated key: ${keyId}`);
    }
  }

  removeExpiredKeys() {
    const cutoffDate = new Date(Date.now() - (this.keyValidityDays * 24 * 60 * 60 * 1000));
    
    for (const [keyId, key] of this.keys.entries()) {
      if (key.createdAt < cutoffDate) {
        try {
          // Remove from memory
          this.keys.delete(keyId);
          
          // Remove files
          const privateKeyPath = path.join(this.keysPath, `private-${keyId}.pem`);
          const publicKeyPath = path.join(this.keysPath, `public-${keyId}.pem`);
          
          if (fs.existsSync(privateKeyPath)) {
            fs.unlinkSync(privateKeyPath);
          }
          if (fs.existsSync(publicKeyPath)) {
            fs.unlinkSync(publicKeyPath);
          }
          
          console.log(`🗑️ Removed expired key: ${keyId}`);
        } catch (error) {
          console.warn(`⚠️ Failed to remove expired key ${keyId}:`, error.message);
        }
      }
    }
  }

  getPrivateKey(keyId = null) {
    if (keyId) {
      // Get specific key
      const key = this.keys.get(keyId);
      if (!key || !key.isActive) {
        throw new Error(`Private key not available: ${keyId}`);
      }
      return key.privateKey;
    } else {
      // Get the most recent active key for signing
      const activeKeys = Array.from(this.keys.entries())
        .filter(([, key]) => key.isActive)
        .sort(([,a], [,b]) => b.createdAt - a.createdAt);
      
      if (activeKeys.length === 0) {
        throw new Error('No active private keys available for signing.');
      }
      
      return activeKeys[0][1].privateKey;
    }
  }

  getPublicKey(keyId = null) {
    if (keyId) {
      // Get specific key
      const key = this.keys.get(keyId);
      if (!key) {
        throw new Error(`Public key not available: ${keyId}`);
      }
      return key.publicKey;
    } else {
      // Get the most recent key for validation (can be inactive)
      const allKeys = Array.from(this.keys.entries())
        .sort(([,a], [,b]) => b.createdAt - a.createdAt);
      
      if (allKeys.length === 0) {
        throw new Error('No public keys available for verification.');
      }
      
      return allKeys[0][1].publicKey;
    }
  }

  getKeyId(keyId = null) {
    if (keyId) {
      // Return the requested keyId if it exists
      if (this.keys.has(keyId)) {
        return keyId;
      }
      throw new Error(`Key ID not found: ${keyId}`);
    } else {
      // Get the most recent active key ID for signing
      const activeKeys = Array.from(this.keys.entries())
        .filter(([, key]) => key.isActive)
        .sort(([,a], [,b]) => b.createdAt - a.createdAt);
      
      if (activeKeys.length === 0) {
        throw new Error('No active keys available to get Key ID.');
      }
      
      return activeKeys[0][0];
    }
  }

  // Get JWKS (JSON Web Key Set) for OAuth2/OpenID Connect compatibility
  // CRITICAL: Includes ALL keys that exist in the system (regardless of active status)
  // This is essential for token validation because:
  // 1. Tokens can be valid for 15 minutes, so we need to support keys for at least that long
  // 2. Keys are already cleaned up after 90 days (keyValidityDays), so old keys are automatically removed
  // 3. If a key exists in the system, it should be available for validation
  // 4. This is standard practice for JWT key rotation - include all non-expired keys in JWKS
  async getJWKS() {
    const jwksKeys = [];
    let hasActiveKeys = false;
    const now = Date.now();
    const maxKeyAge = this.keyValidityDays * 24 * 60 * 60 * 1000; // 90 days in milliseconds
    
    console.log(`[JWKS] Starting JWKS generation with ${this.keys.size} total keys in memory`);
    
    // First, check filesystem for keys that might exist on disk but not in memory
    // This is critical for ensuring all valid keys are available for token validation
    const keysOnDisk = this.getAllKeyIdsOnDisk();
    const keysInMemory = Array.from(this.keys.keys());
    const keysNotInMemory = keysOnDisk.filter(kid => !keysInMemory.includes(kid));
    
    console.log(`[JWKS] Keys on disk: ${keysOnDisk.length} (${keysOnDisk.join(', ')})`);
    console.log(`[JWKS] Keys in memory: ${keysInMemory.length} (${keysInMemory.join(', ')})`);
    
    if (keysNotInMemory.length > 0) {
      console.log(`[JWKS] 🔍 Found ${keysNotInMemory.length} key(s) on disk but not in memory: ${keysNotInMemory.join(', ')}`);
      console.log(`[JWKS] Attempting to load missing keys from disk for JWKS inclusion...`);
      
      // Try to load missing keys from disk
      for (const keyId of keysNotInMemory) {
        try {
          const privateKeyPath = path.join(this.keysPath, `private-${keyId}.pem`);
          const publicKeyPath = path.join(this.keysPath, `public-${keyId}.pem`);
          
          console.log(`[JWKS] Checking key ${keyId}: private=${fs.existsSync(privateKeyPath)}, public=${fs.existsSync(publicKeyPath)}`);
          
          if (fs.existsSync(privateKeyPath) && fs.existsSync(publicKeyPath)) {
            const createdAt = this.extractTimestampFromKeyId(keyId);
            const keyAge = now - createdAt.getTime();
            const isExpired = keyAge > maxKeyAge;
            
            console.log(`[JWKS] Key ${keyId} details: createdAt=${createdAt.toISOString()}, age=${Math.round(keyAge / (24 * 60 * 60 * 1000))} days, expired=${isExpired}`);
            
            // Check if key is still within validity period BEFORE loading
            if (isExpired) {
              console.log(`[JWKS] ⏭️ Skipping expired key ${keyId} from disk (age: ${Math.round(keyAge / (24 * 60 * 60 * 1000))} days, max: ${this.keyValidityDays} days)`);
              continue;
            }
            
            const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
            const publicKey = fs.readFileSync(publicKeyPath, 'utf8');
            
            // Validate key format
            if (!privateKey.includes('-----BEGIN') || !publicKey.includes('-----BEGIN')) {
              console.warn(`[JWKS] ⚠️ Key ${keyId} files exist but are not in valid PEM format`);
              continue;
            }
            
            this.keys.set(keyId, {
              privateKey,
              publicKey,
              createdAt,
              isActive: false // Loaded from disk, mark as inactive (but still valid for JWKS)
            });
            
            console.log(`[JWKS] ✅ Loaded missing key from disk: ${keyId} (age: ${Math.round(keyAge / (24 * 60 * 60 * 1000))} days, will be included in JWKS)`);
          } else {
            console.warn(`[JWKS] ⚠️ Key ${keyId} files incomplete on disk (private exists: ${fs.existsSync(privateKeyPath)}, public exists: ${fs.existsSync(publicKeyPath)})`);
          }
        } catch (error) {
          console.error(`[JWKS] ❌ Failed to load key ${keyId} from disk:`, error.message);
          console.error(`[JWKS] Error stack:`, error.stack);
          console.warn(`[JWKS] This key will NOT be included in JWKS and tokens signed with it may fail validation`);
        }
      }
    } else {
      console.log(`[JWKS] ✅ All keys on disk are already loaded in memory`);
    }
    
    // Include ALL keys that exist in the system (both active and inactive)
    // Only exclude keys that are beyond the validity period (90 days)
    // This ensures tokens signed with any valid key can be validated
    for (const [keyId, key] of this.keys.entries()) {
      const keyAge = now - key.createdAt.getTime();
      const isExpired = keyAge > maxKeyAge;
      
      // Skip only expired keys (older than 90 days)
      // Include all other keys regardless of active status
      if (isExpired) {
        console.log(`[JWKS] Skipping expired key ${keyId} (age: ${Math.round(keyAge / (24 * 60 * 60 * 1000))} days)`);
        continue;
      }
      
      if (key.isActive) {
        hasActiveKeys = true;
      }
      
      try {
        const keyStatus = key.isActive ? 'active' : 'inactive';
        const keyAgeDays = Math.round(keyAge / (24 * 60 * 60 * 1000));
        console.log(`[JWKS] Converting ${keyStatus} key ${keyId} to JWK format (age: ${keyAgeDays} days)...`);
        
        // Validate public key format
        if (!key.publicKey || typeof key.publicKey !== 'string') {
          throw new Error(`Invalid public key format for key ${keyId}`);
        }
        
        // Check if it's a valid PEM format
        if (!key.publicKey.includes('-----BEGIN PUBLIC KEY-----')) {
          throw new Error(`Key ${keyId} is not in PEM format`);
        }
        
        // Convert PEM-formatted public key to SPKI (RS256)
        const publicKey = await importSPKI(key.publicKey, 'RS256');
        const jwk = await exportJWK(publicKey);
        
        // Validate JWK has required fields
        if (!jwk.n || !jwk.e) {
          throw new Error(`JWK missing required fields (n, e) for key ${keyId}`);
        }
        
        // Add required metadata (ensure all required fields are present)
        jwk.kid = keyId;
        jwk.kty = 'RSA'; // Explicitly set key type
        jwk.alg = 'RS256';
        jwk.use = 'sig';
        
        // Ensure exponent is in correct format (should be "AQAB" for RSA)
        if (jwk.e !== 'AQAB') {
          console.warn(`[JWKS] Unexpected exponent value for key ${keyId}: ${jwk.e}, expected AQAB`);
        }
        
        jwksKeys.push(jwk);
        console.log(`[JWKS] Successfully converted ${keyStatus} key ${keyId} to JWK`);
      } catch (error) {
        console.error(`⚠️ Failed to convert key ${keyId} to JWK:`, error.message);
        console.error(`[JWKS] Key details:`, {
          keyId,
          isActive: key.isActive,
          keyAge: Math.round((now - key.createdAt.getTime()) / (24 * 60 * 60 * 1000)) + ' days',
          publicKeyLength: key.publicKey?.length || 0,
          publicKeyPreview: key.publicKey?.substring(0, 50) + '...' || 'undefined',
          error: error.message
        });
        
        // Continue with other keys instead of failing completely
        continue;
      }
    }
    
    if (jwksKeys.length === 0) {
      if (!hasActiveKeys) {
        throw new Error('No active keys available for JWKS');
      } else {
        throw new Error('Failed to convert any active keys to JWK format');
      }
    }
    
    const activeCount = jwksKeys.filter(k => {
      const key = this.keys.get(k.kid);
      return key && key.isActive;
    }).length;
    const inactiveCount = jwksKeys.length - activeCount;
    
    // CRITICAL: Ensure the current active key is always in JWKS
    // This is essential for new tokens to be validatable
    try {
      const currentActiveKeyId = this.getKeyId();
      const activeKeyInJWKS = jwksKeys.some(k => k.kid === currentActiveKeyId);
      
      if (!activeKeyInJWKS) {
        console.error(`❌ [JWKS] CRITICAL: Current active key ${currentActiveKeyId} is NOT in JWKS!`);
        console.error(`[JWKS] This will cause validation failures for new tokens!`);
        console.error(`[JWKS] Attempting to add active key to JWKS...`);
        
        // Try to add the active key
        try {
          const activeKey = this.keys.get(currentActiveKeyId);
          if (activeKey && activeKey.publicKey) {
            const publicKey = await importSPKI(activeKey.publicKey, 'RS256');
            const jwk = await exportJWK(publicKey);
            jwk.kid = currentActiveKeyId;
            jwk.kty = 'RSA';
            jwk.alg = 'RS256';
            jwk.use = 'sig';
            jwksKeys.push(jwk);
            console.log(`✅ [JWKS] Added current active key ${currentActiveKeyId} to JWKS`);
          } else {
            console.error(`❌ [JWKS] Active key ${currentActiveKeyId} not found in memory`);
          }
        } catch (error) {
          console.error(`❌ [JWKS] Failed to add active key to JWKS:`, error.message);
        }
      } else {
        console.log(`✅ [JWKS] Current active key ${currentActiveKeyId} is in JWKS`);
      }
    } catch (error) {
      console.error(`❌ [JWKS] Error checking active key:`, error.message);
    }
    
    // CRITICAL: Double-check that all keys on disk are included
    // This ensures tokens signed with any valid key can be validated
    const finalKeysOnDisk = this.getAllKeyIdsOnDisk();
    const finalKeysInJWKS = jwksKeys.map(k => k.kid);
    const missingFromJWKS = finalKeysOnDisk.filter(kid => {
      // Check if key is expired
      try {
        const createdAt = this.extractTimestampFromKeyId(kid);
        const keyAge = now - createdAt.getTime();
        return keyAge <= maxKeyAge; // Only check non-expired keys
      } catch (error) {
        return false; // Skip keys with invalid timestamps
      }
    }).filter(kid => !finalKeysInJWKS.includes(kid));
    
    if (missingFromJWKS.length > 0) {
      console.warn(`⚠️ [JWKS] Found ${missingFromJWKS.length} valid key(s) on disk not in JWKS: ${missingFromJWKS.join(', ')}`);
      console.warn(`[JWKS] Attempting to load and add missing keys...`);
      
      for (const keyId of missingFromJWKS) {
        try {
          const privateKeyPath = path.join(this.keysPath, `private-${keyId}.pem`);
          const publicKeyPath = path.join(this.keysPath, `public-${keyId}.pem`);
          
          if (fs.existsSync(privateKeyPath) && fs.existsSync(publicKeyPath)) {
            const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
            const publicKey = fs.readFileSync(publicKeyPath, 'utf8');
            const createdAt = this.extractTimestampFromKeyId(keyId);
            const keyAge = now - createdAt.getTime();
            
            if (keyAge > maxKeyAge) {
              console.log(`[JWKS] ⏭️ Skipping expired key ${keyId} (age: ${Math.round(keyAge / (24 * 60 * 60 * 1000))} days)`);
              continue;
            }
            
            // Add to memory if not already there
            if (!this.keys.has(keyId)) {
              this.keys.set(keyId, {
                privateKey,
                publicKey,
                createdAt,
                isActive: false
              });
            }
            
            // Convert to JWK and add to JWKS
            const publicKeyObj = await importSPKI(publicKey, 'RS256');
            const jwk = await exportJWK(publicKeyObj);
            jwk.kid = keyId;
            jwk.kty = 'RSA';
            jwk.alg = 'RS256';
            jwk.use = 'sig';
            jwksKeys.push(jwk);
            console.log(`✅ [JWKS] Added missing key ${keyId} to JWKS`);
          }
        } catch (error) {
          console.error(`❌ [JWKS] Failed to add missing key ${keyId} to JWKS:`, error.message);
        }
      }
    }
    
    console.log(`[JWKS] Generated JWKS with ${jwksKeys.length} keys (${activeCount} active, ${inactiveCount} inactive but valid)`);
    console.log(`[JWKS] Key IDs in JWKS: ${jwksKeys.map(k => k.kid).join(', ')}`);
    
    // Final verification: Log any keys on disk that are still not in JWKS
    const finalCheckKeysOnDisk = this.getAllKeyIdsOnDisk();
    const finalCheckKeysInJWKS = jwksKeys.map(k => k.kid);
    const stillMissing = finalCheckKeysOnDisk.filter(kid => {
      try {
        const createdAt = this.extractTimestampFromKeyId(kid);
        const keyAge = now - createdAt.getTime();
        return keyAge <= maxKeyAge && !finalCheckKeysInJWKS.includes(kid);
      } catch (error) {
        return false;
      }
    });
    
    if (stillMissing.length > 0) {
      console.error(`[JWKS] ❌ CRITICAL: ${stillMissing.length} valid key(s) on disk are STILL not in JWKS after all attempts: ${stillMissing.join(', ')}`);
      console.error(`[JWKS] These keys will cause token validation failures!`);
      for (const missingKid of stillMissing) {
        try {
          const keyInfo = this.getKeyInfo(missingKid);
          console.error(`[JWKS] Missing key ${missingKid}:`, {
            existsOnDisk: true,
            inMemory: this.getAvailableKeyIds().includes(missingKid),
            keyInfo: keyInfo
          });
        } catch (error) {
          console.error(`[JWKS] Could not get info for missing key ${missingKid}:`, error.message);
        }
      }
    } else {
      console.log(`[JWKS] ✅ All valid keys on disk are included in JWKS`);
    }
    
    return {
      keys: jwksKeys
    };
  }

  // Get public key in PEM format for direct validation
  getPublicKeyPEM(keyId = null) {
    return this.getPublicKey(keyId);
  }

  // Get all available key IDs (from memory)
  getAvailableKeyIds() {
    return Array.from(this.keys.keys());
  }

  // Check if a key exists on disk (even if not loaded in memory)
  keyExistsOnDisk(keyId) {
    try {
      const privateKeyPath = path.join(this.keysPath, `private-${keyId}.pem`);
      const publicKeyPath = path.join(this.keysPath, `public-${keyId}.pem`);
      return fs.existsSync(privateKeyPath) && fs.existsSync(publicKeyPath);
    } catch (error) {
      return false;
    }
  }

  // Get all key IDs that exist on disk (including those not in memory)
  getAllKeyIdsOnDisk() {
    try {
      const files = fs.readdirSync(this.keysPath);
      const privateKeyFiles = files.filter(file => file.startsWith('private-') && file.endsWith('.pem'));
      return privateKeyFiles.map(file => file.replace('private-', '').replace('.pem', ''));
    } catch (error) {
      console.error('Error reading keys directory:', error);
      return [];
    }
  }

  // Get key information
  getKeyInfo(keyId) {
    const key = this.keys.get(keyId);
    const existsOnDisk = this.keyExistsOnDisk(keyId);
    
    if (!key && !existsOnDisk) {
      return null;
    }
    
    const info = {
      keyId,
      existsInMemory: !!key,
      existsOnDisk: existsOnDisk,
      inJWKS: false // Will be set by caller if needed
    };
    
    if (key) {
      info.createdAt = key.createdAt;
      info.isActive = key.isActive;
      info.age = Date.now() - key.createdAt.getTime();
      info.ageDays = Math.round((Date.now() - key.createdAt.getTime()) / (24 * 60 * 60 * 1000));
    } else if (existsOnDisk) {
      // Try to extract timestamp from keyId
      const timestampMatch = keyId.match(/sso-key-(\d+)/);
      if (timestampMatch) {
        const createdAt = new Date(parseInt(timestampMatch[1]));
        info.createdAt = createdAt;
        info.age = Date.now() - createdAt.getTime();
        info.ageDays = Math.round((Date.now() - createdAt.getTime()) / (24 * 60 * 60 * 1000));
        info.isActive = false; // Not in memory, so not active
      }
    }
    
    return info;
  }

  // Force key rotation
  rotateKey() {
    console.log('🔄 Forcing key rotation...');
    return this.generateNewKey();
  }

  // Check if key rotation is needed
  shouldRotateKey() {
    const activeKeys = Array.from(this.values())
      .filter(key => key.isActive);
    
    if (activeKeys.length === 0) {
      return true;
    }
    
    // Check if the newest key is older than half the validity period
    const newestKey = activeKeys.sort((a, b) => b.createdAt - a.createdAt)[0];
    const halfValidityPeriod = (this.keyValidityDays / 2) * 24 * 60 * 60 * 1000;
    
    return (Date.now() - newestKey.createdAt.getTime()) > halfValidityPeriod;
  }
}

// Create singleton instance
const jwtKeyManager = new JWTKeyManager();

module.exports = jwtKeyManager;