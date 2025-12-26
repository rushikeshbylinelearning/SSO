const UserSession = require('../models/UserSession');
const RevokedToken = require('../models/RevokedToken');
const User = require('../models/User');

/**
 * GET /api/sessions
 * Get all active sessions for the current user
 */
exports.getUserSessions = async (req, res) => {
  try {
    const userId = req.user.id;
    const includeRevoked = req.query.includeRevoked === 'true';
    
    const sessions = await UserSession.getUserSessions(userId, includeRevoked);
    
    res.json({
      success: true,
      sessions: sessions.map(session => ({
        sessionId: session.sessionId.substring(0, 16) + '...', // Partial ID for display
        deviceInfo: session.deviceInfo,
        lastActivity: session.lastActivity,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        revoked: session.revoked,
        revokedAt: session.revokedAt,
        revocationReason: session.revocationReason,
        clientId: session.clientId,
        sessionType: session.sessionType,
        isCurrent: session.sessionId === req.session?.sessionId // If we track current session
      }))
    });
  } catch (error) {
    console.error('Error getting user sessions:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to get user sessions'
    });
  }
};

/**
 * DELETE /api/sessions/:sessionId
 * Revoke a specific session
 */
exports.revokeSession = async (req, res) => {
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
    
    // Find session (must belong to user)
    const session = await UserSession.findOne({
      sessionId,
      userId
    });
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'SESSION_NOT_FOUND',
        message: 'Session not found or not owned by user'
      });
    }
    
    if (session.revoked) {
      return res.status(400).json({
        success: false,
        error: 'SESSION_ALREADY_REVOKED',
        message: 'Session has already been revoked'
      });
    }
    
    // Revoke session
    await session.revoke('user_logout');
    
    // If session has a token ID, also revoke the token
    if (session.tokenId) {
      try {
        await RevokedToken.revokeToken(session.tokenId, 3600); // 1 hour default
      } catch (tokenError) {
        console.warn('Failed to revoke token for session:', tokenError.message);
        // Continue even if token revocation fails
      }
    }
    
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
};

/**
 * POST /api/sessions/revoke-all
 * Revoke all sessions for the current user (global logout)
 */
exports.revokeAllSessions = async (req, res) => {
  try {
    const userId = req.user.id;
    
    // Get sessions before revoking (for backchannel logout)
    const sessions = await UserSession.find({
      userId,
      revoked: false,
      expiresAt: { $gt: new Date() }
    });
    
    // Revoke all user sessions
    const revokedCount = await UserSession.revokeUserSessions(userId, 'global_logout');
    
    // PHASE 4: Send OIDC backchannel logout (best effort, non-blocking)
    if (sessions.length > 0) {
      setImmediate(async () => {
        try {
          const BackchannelLogoutService = require('../services/backchannelLogout');
          const User = require('../models/User');
          const user = await User.findById(userId);
          if (user) {
            await BackchannelLogoutService.sendBackchannelLogout(user, sessions);
          }
        } catch (bclError) {
          console.warn('Backchannel logout error (non-blocking):', bclError.message);
        }
      });
    }
    
    // Also revoke all tokens for the user
    // Note: This is a simplified approach - in production, you'd want to track all token IDs
    // For now, we rely on token expiration and revocation checks
    
    console.log(`🔒 Global logout: Revoked ${revokedCount} sessions for user ${userId}`);
    
    res.json({
      success: true,
      message: 'All sessions revoked successfully',
      revokedCount
    });
  } catch (error) {
    console.error('Error revoking all sessions:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to revoke all sessions'
    });
  }
};

/**
 * POST /api/sessions/revoke-others
 * Revoke all other sessions except the current one
 */
exports.revokeOtherSessions = async (req, res) => {
  try {
    const userId = req.user.id;
    const currentSessionId = req.session?.sessionId;
    
    if (!currentSessionId) {
      return res.status(400).json({
        success: false,
        error: 'CURRENT_SESSION_NOT_FOUND',
        message: 'Current session not found'
      });
    }
    
    const revokedCount = await UserSession.revokeOtherUserSessions(userId, currentSessionId, 'user_logout');
    
    res.json({
      success: true,
      message: 'Other sessions revoked successfully',
      revokedCount
    });
  } catch (error) {
    console.error('Error revoking other sessions:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to revoke other sessions'
    });
  }
};

/**
 * GET /api/sessions/stats
 * Get session statistics for the current user
 */
exports.getSessionStats = async (req, res) => {
  try {
    const userId = req.user.id;
    
    const activeCount = await UserSession.getConcurrentSessionCount(userId);
    const totalCount = await UserSession.countDocuments({ userId });
    
    res.json({
      success: true,
      stats: {
        activeSessions: activeCount,
        totalSessions: totalCount,
        revokedSessions: totalCount - activeCount
      }
    });
  } catch (error) {
    console.error('Error getting session stats:', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to get session stats'
    });
  }
};

/**
 * POST /api/admin/sessions/:userId/revoke-all
 * Admin endpoint: Revoke all sessions for a specific user
 */
exports.adminRevokeUserSessions = async (req, res) => {
  try {
    const { userId } = req.params;
    const adminId = req.user.id;
    
    // Verify user exists
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'USER_NOT_FOUND',
        message: 'User not found'
      });
    }
    
    // Revoke all sessions
    const revokedCount = await UserSession.revokeUserSessions(userId, 'admin_termination');
    
    console.log(`🔒 Admin ${adminId} revoked ${revokedCount} sessions for user ${userId}`);
    
    res.json({
      success: true,
      message: `Revoked ${revokedCount} sessions for user ${user.email}`,
      revokedCount
    });
  } catch (error) {
    console.error('Error revoking user sessions (admin):', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to revoke user sessions'
    });
  }
};

/**
 * GET /api/admin/sessions/:userId
 * Admin endpoint: Get all sessions for a specific user
 */
exports.adminGetUserSessions = async (req, res) => {
  try {
    const { userId } = req.params;
    const includeRevoked = req.query.includeRevoked === 'true';
    
    // Verify user exists
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'USER_NOT_FOUND',
        message: 'User not found'
      });
    }
    
    const sessions = await UserSession.getUserSessions(userId, includeRevoked);
    
    res.json({
      success: true,
      user: {
        id: user._id,
        email: user.email,
        name: user.name
      },
      sessions: sessions.map(session => ({
        sessionId: session.sessionId.substring(0, 16) + '...',
        deviceInfo: session.deviceInfo,
        lastActivity: session.lastActivity,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        revoked: session.revoked,
        revokedAt: session.revokedAt,
        revocationReason: session.revocationReason,
        clientId: session.clientId,
        sessionType: session.sessionType
      }))
    });
  } catch (error) {
    console.error('Error getting user sessions (admin):', error);
    res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: 'Failed to get user sessions'
    });
  }
};

