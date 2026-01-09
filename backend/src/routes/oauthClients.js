const express = require('express');
const router = express.Router();
const oauthClientController = require('../controllers/oauthClientController');
const { protect, requireAdmin } = require('../middleware/auth');

/**
 * OAuth Client Management Routes
 * Admin only - for managing OAuth 2.0 / OIDC clients
 */

router.use(protect);
router.use(requireAdmin);

router.post('/clients', oauthClientController.createClient);
router.get('/clients', oauthClientController.listClients);
router.get('/clients/:id', oauthClientController.getClient);
router.put('/clients/:id', oauthClientController.updateClient);
router.delete('/clients/:id', oauthClientController.deleteClient);

module.exports = router;




