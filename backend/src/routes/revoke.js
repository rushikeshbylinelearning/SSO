const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const RevokedToken = require('../models/RevokedToken');
const Session = require('../models/Session');

/**
 * POST /api/auth/revoke
 * Revoke a specific token
 */
router.post('/revoke', protect, async (req, res) => {
  try {
    const { token } = req.body;
    const userId = req.user.id;
    
    if (!token) {
      return res.status(400).json({
        success: false,
        error: 'MISSING_TOKEN',
        message: 'Token is required'
      });
    }
    
    await RevokedToken.revokeToken(
      token,
      userId,
      'manual',
      req.ip || req.connection.remoteAddress
    );
    
    res.json({
      success: true,
      message: 'Token revoked successfully'
    });
    
  } catch (error) {
    console.error('Error revoking token:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to revoke token'
    });
  }
});

/**
 * POST /api/auth/revoke-all
 * Revoke all tokens for the current user
 */
router.post('/revoke-all', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    
    // Revoke all user sessions
    const sessionsRevoked = await Session.revokeUserSessions(userId);
    
    // Note: Token revocation requires tracking issued tokens
    // For now, we revoke sessions and mark tokens for revocation on next validation
    
    res.json({
      success: true,
      message: 'All sessions revoked successfully',
      sessionsRevoked
    });
    
  } catch (error) {
    console.error('Error revoking all tokens:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to revoke tokens'
    });
  }
});

module.exports = router;




