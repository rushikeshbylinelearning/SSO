const User = require('../models/User');
const ServiceAccount = require('../models/ServiceAccount');

/**
 * Conditional Access Middleware
 * 
 * PHASE 6: Implements conditional access controls
 * - IP allow/deny rules
 * - Device fingerprinting
 * - Step-up MFA triggers
 */

/**
 * Check IP allow/deny rules for user
 * @param {String} userId - User ID
 * @param {String} ipAddress - Client IP address
 * @returns {Promise<Object>} - { allowed: boolean, reason?: string }
 */
async function checkIPRules(userId, ipAddress) {
  try {
    const user = await User.findById(userId);
    if (!user) {
      return { allowed: false, reason: 'User not found' };
    }
    
    // TODO: Add IP allow/deny lists to User model
    // For now, this is a placeholder for future implementation
    // const allowedIPs = user.allowedIPs || [];
    // const deniedIPs = user.deniedIPs || [];
    
    // Check denylist first
    // if (deniedIPs.length > 0) {
    //   for (const deniedIP of deniedIPs) {
    //     if (matchesIP(ipAddress, deniedIP)) {
    //       return { allowed: false, reason: 'IP address is in denylist' };
    //     }
    //   }
    // }
    
    // Check allowlist (if configured)
    // if (allowedIPs.length > 0) {
    //   let allowed = false;
    //   for (const allowedIP of allowedIPs) {
    //     if (matchesIP(ipAddress, allowedIP)) {
    //       allowed = true;
    //       break;
    //     }
    //   }
    //   if (!allowed) {
    //     return { allowed: false, reason: 'IP address not in allowlist' };
    //   }
    // }
    
    // Default: allow if no rules configured
    return { allowed: true };
  } catch (error) {
    console.error('Error checking IP rules:', error);
    // Fail open (allow) if check fails
    return { allowed: true };
  }
}

/**
 * Generate device fingerprint
 * @param {Object} req - Express request object
 * @returns {String} - Device fingerprint hash
 */
function generateDeviceFingerprint(req) {
  const crypto = require('crypto');
  
  const components = [
    req.get('user-agent') || '',
    req.get('accept-language') || '',
    req.get('accept-encoding') || '',
    req.ip || req.connection.remoteAddress || '',
    req.get('accept') || ''
  ];
  
  const fingerprint = components.join('|');
  return crypto.createHash('sha256').update(fingerprint).digest('hex');
}

/**
 * Check if step-up MFA is required
 * @param {Object} user - User object
 * @param {String} action - Action being performed
 * @param {Object} context - Additional context (IP, device, etc.)
 * @returns {Promise<Object>} - { required: boolean, reason?: string }
 */
async function checkStepUpMFA(user, action, context = {}) {
  // TODO: Implement step-up MFA logic
  // This would check:
  // - Sensitive actions (admin operations, password change, etc.)
  // - Unusual locations (new IP, new device)
  // - Time-based triggers (after hours, etc.)
  
  // For now, return not required
  return { required: false };
}

/**
 * Check if IP matches pattern (supports CIDR)
 */
function matchesIP(ip, pattern) {
  if (ip === pattern) {
    return true;
  }
  
  // Check CIDR notation
  if (pattern.includes('/')) {
    const [network, prefixLength] = pattern.split('/');
    const ipNum = ipToNumber(ip);
    const networkNum = ipToNumber(network);
    const mask = (0xFFFFFFFF << (32 - parseInt(prefixLength))) >>> 0;
    
    return (ipNum & mask) === (networkNum & mask);
  }
  
  return false;
}

/**
 * Convert IP address to number
 */
function ipToNumber(ip) {
  const parts = ip.split('.').map(Number);
  return (parts[0] << 24) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

/**
 * Conditional Access Middleware
 * Checks IP rules and device fingerprinting
 */
const conditionalAccess = async (req, res, next) => {
  try {
    // Only apply to authenticated requests
    if (!req.user || !req.user.id) {
      return next();
    }
    
    const clientIP = req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for']?.split(',')[0]?.trim();
    
    // Check IP rules
    const ipCheck = await checkIPRules(req.user.id, clientIP);
    if (!ipCheck.allowed) {
      console.warn(`⚠️ Conditional access: IP denied for user ${req.user.id} from ${clientIP}: ${ipCheck.reason}`);
      return res.status(403).json({
        error: 'access_denied',
        message: `Access denied: ${ipCheck.reason}`
      });
    }
    
    // Generate device fingerprint (for tracking, not blocking yet)
    const deviceFingerprint = generateDeviceFingerprint(req);
    req.deviceFingerprint = deviceFingerprint;
    
    // Check step-up MFA (if needed)
    // For now, this is a placeholder - MFA implementation comes later
    // const mfaCheck = await checkStepUpMFA(req.user, req.path, { ip: clientIP, device: deviceFingerprint });
    // if (mfaCheck.required) {
    //   return res.status(403).json({
    //     error: 'mfa_required',
    //     message: 'Additional authentication required',
    //     reason: mfaCheck.reason
    //   });
    // }
    
    next();
  } catch (error) {
    console.error('Error in conditional access middleware:', error);
    // Fail open (allow) if middleware fails
    next();
  }
};

module.exports = {
  conditionalAccess,
  checkIPRules,
  generateDeviceFingerprint,
  checkStepUpMFA,
  matchesIP
};



