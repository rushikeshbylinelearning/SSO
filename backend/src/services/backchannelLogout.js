const axios = require('axios');

/**
 * OIDC Backchannel Logout Service
 * 
 * Implements OIDC Back-Channel Logout (BCL) per OpenID Connect Back-Channel Logout 1.0
 * Sends logout tokens to registered clients when user logs out
 */
class BackchannelLogoutService {
  /**
   * Send backchannel logout request to a client
   * @param {String} logoutToken - JWT logout token
   * @param {String} backchannelLogoutUri - Client's backchannel logout endpoint
   * @returns {Promise<Object>} - { success: boolean, error?: string }
   */
  static async sendLogoutToken(logoutToken, backchannelLogoutUri) {
    try {
      const response = await axios.post(
        backchannelLogoutUri,
        {
          logout_token: logoutToken
        },
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          timeout: 5000 // 5 second timeout
        }
      );
      
      // OIDC spec: 200 OK means logout was successful
      if (response.status === 200) {
        return { success: true };
      }
      
      return { success: false, error: `Unexpected status: ${response.status}` };
    } catch (error) {
      // Log but don't fail - backchannel logout is best effort
      console.warn(`⚠️ Backchannel logout failed for ${backchannelLogoutUri}:`, error.message);
      return { success: false, error: error.message };
    }
  }
  
  /**
   * Generate logout token (JWT) for backchannel logout
   * @param {Object} user - User object
   * @param {String} clientId - OAuth client ID
   * @param {String} sessionId - Session ID being logged out
   * @returns {String} - JWT logout token
   */
  static generateLogoutToken(user, clientId, sessionId) {
    const jwt = require('jsonwebtoken');
    const jwtKeyManager = require('../utils/jwtKeys');
    
    const privateKey = jwtKeyManager.getPrivateKey();
    const keyId = jwtKeyManager.getKeyId();
    
    const payload = {
      iss: 'sso-portal',
      sub: user._id.toString(),
      aud: clientId,
      iat: Math.floor(Date.now() / 1000),
      jti: `logout-${sessionId}-${Date.now()}`,
      events: {
        'http://schemas.openid.net/event/backchannel-logout': {}
      },
      sid: sessionId // Session ID (optional but recommended)
    };
    
    const logoutToken = jwt.sign(payload, privateKey, {
      algorithm: 'RS256',
      issuer: 'sso-portal',
      audience: clientId,
      keyid: keyId,
      expiresIn: '5m' // Short-lived logout token
    });
    
    return logoutToken;
  }
  
  /**
   * Send backchannel logout to all registered OAuth clients
   * @param {Object} user - User object
   * @param {Array} sessions - Array of user sessions being logged out
   * @returns {Promise<Object>} - { sent: number, failed: number, results: Array }
   */
  static async sendBackchannelLogout(user, sessions = []) {
    const OAuthClient = require('../models/OAuthClient');
    
    try {
      // Find all OAuth clients that support backchannel logout
      const clients = await OAuthClient.find({
        isActive: true,
        supportsOIDC: true,
        // Note: We'd need to add backchannelLogoutUri field to OAuthClient model
        // For now, we'll use a placeholder
      });
      
      const results = [];
      let sent = 0;
      let failed = 0;
      
      // For each client, send logout token for each session
      for (const client of clients) {
        // TODO: Add backchannelLogoutUri to OAuthClient model
        // For now, skip if not configured
        if (!client.backchannelLogoutUri) {
          continue;
        }
        
        for (const session of sessions) {
          try {
            const logoutToken = this.generateLogoutToken(user, client.clientId, session.sessionId);
            const result = await this.sendLogoutToken(logoutToken, client.backchannelLogoutUri);
            
            results.push({
              clientId: client.clientId,
              sessionId: session.sessionId,
              success: result.success,
              error: result.error
            });
            
            if (result.success) {
              sent++;
            } else {
              failed++;
            }
          } catch (error) {
            console.error(`Error sending backchannel logout to ${client.clientId}:`, error);
            failed++;
            results.push({
              clientId: client.clientId,
              sessionId: session.sessionId,
              success: false,
              error: error.message
            });
          }
        }
      }
      
      console.log(`📤 Backchannel logout: Sent ${sent} requests, ${failed} failed`);
      
      return {
        sent,
        failed,
        results
      };
    } catch (error) {
      console.error('Error in backchannel logout:', error);
      return {
        sent: 0,
        failed: 0,
        results: [],
        error: error.message
      };
    }
  }
}

module.exports = BackchannelLogoutService;




