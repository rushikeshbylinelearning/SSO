const express = require('express');
const router = express.Router();
const serviceAccountController = require('../controllers/serviceAccountController');
const { protect, requireAdmin } = require('../middleware/auth');

/**
 * Service Account Management Routes
 * 
 * PHASE 6: Service-to-service authentication
 * Admin only - for managing service accounts
 */

router.use(protect);
router.use(requireAdmin);

router.post('/', serviceAccountController.createServiceAccount);
router.get('/', serviceAccountController.listServiceAccounts);
router.get('/:id', serviceAccountController.getServiceAccount);
router.put('/:id', serviceAccountController.updateServiceAccount);
router.delete('/:id', serviceAccountController.deleteServiceAccount);
router.post('/:id/rotate-secret', serviceAccountController.rotateSecret);

module.exports = router;



