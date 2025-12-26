const express = require('express');
const router = express.Router();
const sessionController = require('../controllers/sessionController');
const { protect, requireAdmin } = require('../middleware/auth');

/**
 * User Session Management Routes
 * 
 * Implements:
 * - Session listing
 * - Session revocation
 * - Global logout
 * - Concurrent session management
 */

// User endpoints (require authentication)
router.use(protect);

// GET /api/sessions - Get all active sessions for current user
router.get('/', sessionController.getUserSessions);

// GET /api/sessions/stats - Get session statistics
router.get('/stats', sessionController.getSessionStats);

// DELETE /api/sessions/:sessionId - Revoke a specific session
router.delete('/:sessionId', sessionController.revokeSession);

// POST /api/sessions/revoke-all - Revoke all sessions (global logout)
router.post('/revoke-all', sessionController.revokeAllSessions);

// POST /api/sessions/revoke-others - Revoke all other sessions except current
router.post('/revoke-others', sessionController.revokeOtherSessions);

// Admin endpoints (separate route group)
const adminRouter = express.Router();
adminRouter.use(protect);
adminRouter.use(requireAdmin);

// GET /api/sessions/admin/:userId - Get all sessions for a specific user (admin)
adminRouter.get('/:userId', sessionController.adminGetUserSessions);

// POST /api/sessions/admin/:userId/revoke-all - Revoke all sessions for a user (admin)
adminRouter.post('/:userId/revoke-all', sessionController.adminRevokeUserSessions);

router.use('/admin', adminRouter);

module.exports = router;

