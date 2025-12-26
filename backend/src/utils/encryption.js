const crypto = require('crypto');

class EncryptionService {
  constructor() {
    // CRITICAL SECURITY FIX: Fail fast if encryption key is not set
    // No default fallback - this prevents using weak default keys in production
    if (!process.env.ENCRYPTION_KEY) {
      console.error('❌ CRITICAL: ENCRYPTION_KEY environment variable is not set!');
      console.error('❌ The application cannot start securely without an encryption key.');
      console.error('❌ Please set ENCRYPTION_KEY in your .env file (must be exactly 32 characters).');
      console.error('❌ Generate a secure key using: node -e "console.log(require(\'crypto\').randomBytes(16).toString(\'hex\'))"');
      throw new Error('ENCRYPTION_KEY environment variable is required. Application cannot start without it.');
    }
    
    this.encryptionKey = process.env.ENCRYPTION_KEY;
    
    // Validate key length
    if (this.encryptionKey.length !== 32) {
      console.error('❌ CRITICAL: ENCRYPTION_KEY must be exactly 32 characters!');
      console.error(`❌ Current length: ${this.encryptionKey.length} characters`);
      console.error('❌ Generate a secure key using: node -e "console.log(require(\'crypto\').randomBytes(16).toString(\'hex\'))"');
      throw new Error('ENCRYPTION_KEY must be exactly 32 characters. Application cannot start with invalid key.');
    }
    
    // Use PBKDF2 for key derivation (more secure than direct use)
    // Derive a 32-byte key from the provided key using PBKDF2
    const salt = 'sso-portal-encryption-salt-v1'; // Fixed salt for consistency
    this.derivedKey = crypto.pbkdf2Sync(this.encryptionKey, salt, 100000, 32, 'sha256');
    
    this.algorithm = 'aes-256-cbc';
    
    console.log('✅ Encryption service initialized with secure key derivation (PBKDF2)');
  }

  /**
   * Encrypt sensitive data
   * @param {string} text - The text to encrypt
   * @returns {string} - Encrypted data in format: iv:authTag:encryptedData
   */
  encrypt(text) {
    try {
      if (!text || typeof text !== 'string') {
        throw new Error('Invalid input: text must be a non-empty string');
      }

      // Use AES-256-CBC for better compatibility
      const algorithm = 'aes-256-cbc';
      const iv = crypto.randomBytes(16);
      // Use derived key instead of raw encryption key
      const cipher = crypto.createCipheriv(algorithm, this.derivedKey, iv);
      
      // Encrypt the text
      let encrypted = cipher.update(text, 'utf8', 'hex');
      encrypted += cipher.final('hex');
      
      // Combine iv and encrypted data
      const result = `${iv.toString('hex')}:${encrypted}`;
      
      console.log('🔐 Credential encrypted successfully');
      return result;
    } catch (error) {
      console.error('❌ Encryption failed:', error.message);
      throw new Error('Failed to encrypt data');
    }
  }

  /**
   * Decrypt sensitive data
   * @param {string} encryptedData - The encrypted data in format: iv:authTag:encryptedData
   * @returns {string} - Decrypted text
   */
  decrypt(encryptedData) {
    try {
      if (!encryptedData || typeof encryptedData !== 'string') {
        throw new Error('Invalid input: encryptedData must be a non-empty string');
      }

      // Split the encrypted data
      const parts = encryptedData.split(':');
      if (parts.length !== 2) {
        throw new Error('Invalid encrypted data format');
      }

      const [ivHex, encrypted] = parts;
      
      // Convert hex strings back to buffers
      const iv = Buffer.from(ivHex, 'hex');
      
      // Create decipher
      const algorithm = 'aes-256-cbc';
      // Use derived key instead of raw encryption key
      const decipher = crypto.createDecipheriv(algorithm, this.derivedKey, iv);
      
      // Decrypt the data
      let decrypted = decipher.update(encrypted, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      
      console.log('🔓 Credential decrypted successfully');
      return decrypted;
    } catch (error) {
      console.error('❌ Decryption failed:', error.message);
      throw new Error('Failed to decrypt data');
    }
  }

  /**
   * Hash sensitive data for comparison (one-way)
   * @param {string} text - The text to hash
   * @returns {string} - SHA-256 hash
   */
  hash(text) {
    try {
      if (!text || typeof text !== 'string') {
        throw new Error('Invalid input: text must be a non-empty string');
      }
      
      const hash = crypto.createHash('sha256');
      hash.update(text + this.encryptionKey); // Add salt with encryption key
      return hash.digest('hex');
    } catch (error) {
      console.error('❌ Hashing failed:', error.message);
      throw new Error('Failed to hash data');
    }
  }

  /**
   * Generate a secure random string
   * @param {number} length - Length of the random string
   * @returns {string} - Random string
   */
  generateRandomString(length = 32) {
    return crypto.randomBytes(Math.ceil(length / 2)).toString('hex').substring(0, length);
  }

  /**
   * Verify if the encryption service is properly configured
   * @returns {boolean} - True if properly configured
   */
  isConfigured() {
    try {
      const testData = 'test-encryption-data';
      const encrypted = this.encrypt(testData);
      const decrypted = this.decrypt(encrypted);
      return decrypted === testData;
    } catch (error) {
      console.error('❌ Encryption service not properly configured:', error.message);
      console.error('❌ This will cause credential creation to fail');
      return false;
    }
  }
}

// Create singleton instance
const encryptionService = new EncryptionService();

// Log configuration status
if (encryptionService.isConfigured()) {
  console.log('✅ Encryption service initialized successfully');
} else {
  console.error('❌ Encryption service failed to initialize');
}

module.exports = encryptionService;
