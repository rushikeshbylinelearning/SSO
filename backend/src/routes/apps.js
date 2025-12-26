const express = require('express');
const router = express.Router();
const { 
  getApps, 
  getAllApps, 
  getCategories, 
  getApp, 
  createApp, 
  updateApp, 
  deleteApp, 
  toggleAppStatus,
  generateSSOUrl,
  generateSSOToken,
  generateIntegration,
  getIntegrationStatus,
  cleanupIntegration
} = require('../controllers/appController');
const { protect, requireAdmin } = require('../middleware/auth');
const { 
  validateApp, 
  validateAppUpdate, 
  validateMongoId, 
  validatePagination 
} = require('../middleware/validation');
const { auditMiddleware } = require('../middleware/auditLog');

// Public routes (for logged-in users)
router.get('/', protect, getApps);
router.get('/categories', getCategories);
router.get('/:id/sso-url', protect, validateMongoId, generateSSOUrl);
router.post('/:id/generate-sso-token', protect, validateMongoId, generateSSOToken);

// Admin-only routes (must come before /:id route)
router.get('/all', protect, requireAdmin, validatePagination, getAllApps);
router.get('/:id', protect, validateMongoId, getApp);
router.post('/', protect, requireAdmin, validateApp, auditMiddleware.createApp, createApp);
router.put('/:id', protect, requireAdmin, validateMongoId, validateAppUpdate, auditMiddleware.updateApp, updateApp);
router.delete('/:id', protect, requireAdmin, validateMongoId, auditMiddleware.deleteApp, deleteApp);
router.put('/:id/toggle', protect, requireAdmin, validateMongoId, 
  (req, res, next) => {
    // Determine if this is activate or deactivate based on current status
    const middleware = req.body.isActive ? auditMiddleware.appActivate : auditMiddleware.appDeactivate;
    return middleware(req, res, next);
  }, 
  toggleAppStatus);

// SSO Integration management routes (Admin only)
router.post('/:id/generate-integration', protect, requireAdmin, validateMongoId, generateIntegration);
router.get('/:id/integration-status', protect, requireAdmin, validateMongoId, getIntegrationStatus);
router.delete('/:id/integration', protect, requireAdmin, validateMongoId, cleanupIntegration);

module.exports = router;