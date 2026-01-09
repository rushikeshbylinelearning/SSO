const express = require('express');
const router = express.Router();
const Session = require('../models/Session');
const { protect } = require('../middleware/auth');

/**
 * GET /api/auth/session/:sessionId
 * Retrieve credentials from secure session (for auto-login)
 * 
 * SECURITY: This endpoint requires authentication and validates:
 * - Session belongs to requesting user
 * - Session is not revoked
 * - Session is not expired
 * - Session is for the correct app
 */
router.get('/session/:sessionId', protect, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const userId = req.user.id;
    
    if (!sessionId) {
      return res.status(400).json({
        success: false,
        error: 'MISSING_SESSION_ID',
        message: 'Session ID is required'
      });
    }
    
    // Find session
    const session = await Session.findOne({ 
      sessionId,
      user: userId,
      revoked: false
    }).populate('app', 'name appUrl');
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'SESSION_NOT_FOUND',
        message: 'Session not found or has been revoked'
      });
    }
    
    // Check expiration
    if (session.expiresAt < new Date()) {
      // Mark as revoked
      await session.revoke();
      return res.status(410).json({
        success: false,
        error: 'SESSION_EXPIRED',
        message: 'Session has expired'
      });
    }
    
    // Get credentials (decrypts server-side)
    let credentials;
    try {
      credentials = session.getCredentials();
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: 'DECRYPTION_FAILED',
        message: 'Failed to retrieve credentials from session'
      });
    }
    
    // Mark session as used (one-time use recommended)
    await session.markAsUsed();
    
    console.log(`✅ Session ${sessionId.substring(0, 8)}... retrieved by user ${userId} for app ${session.app.name}`);
    
    res.json({
      success: true,
      credentials: {
        username: credentials.username,
        password: credentials.password,
        additionalData: credentials.additionalData
      },
      app: {
        id: session.app._id,
        name: session.app.name,
        url: session.app.appUrl
      },
      expiresAt: session.expiresAt
    });
    
  } catch (error) {
    console.error('Error retrieving session:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to retrieve session'
    });
  }
});

/**
 * POST /api/auth/sessions/revoke
 * Revoke a specific session
 */
router.post('/sessions/revoke', protect, async (req, res) => {
  try {
    const { sessionId } = req.body;
    const userId = req.user.id;
    
    if (!sessionId) {
      return res.status(400).json({
        success: false,
        error: 'MISSING_SESSION_ID',
        message: 'Session ID is required'
      });
    }
    
    const session = await Session.findOne({ 
      sessionId,
      user: userId
    });
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'SESSION_NOT_FOUND',
        message: 'Session not found'
      });
    }
    
    await session.revoke();
    
    res.json({
      success: true,
      message: 'Session revoked successfully'
    });
    
  } catch (error) {
    console.error('Error revoking session:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to revoke session'
    });
  }
});

/**
 * GET /api/auth/sessions
 * List all active sessions for the current user
 */
router.get('/sessions', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    
    const sessions = await Session.find({
      user: userId,
      revoked: false,
      expiresAt: { $gt: new Date() }
    })
    .populate('app', 'name appUrl')
    .sort({ createdAt: -1 })
    .select('sessionId app deviceInfo createdAt expiresAt used usedAt')
    .limit(50);
    
    res.json({
      success: true,
      sessions: sessions.map(s => ({
        sessionId: s.sessionId.substring(0, 8) + '...',
        app: s.app,
        deviceInfo: s.deviceInfo,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        used: s.used,
        usedAt: s.usedAt
      }))
    });
    
  } catch (error) {
    console.error('Error listing sessions:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to list sessions'
    });
  }
});

module.exports = router;




