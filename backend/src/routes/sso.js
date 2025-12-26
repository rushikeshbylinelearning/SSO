const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const ssoController = require('../controllers/ssoController');

// All SSO routes require authentication
router.use(protect);

// POST /api/sso/authenticate - Perform SSO authentication
router.post('/authenticate', ssoController.authenticate);

// GET /api/sso/validate - Validate SSO token
router.get('/validate', ssoController.validateToken);

// POST /api/sso/launch - Launch application with SSO
router.post('/launch', ssoController.launchApp);

// GET /api/sso/integration/:appId - Get SSO integration code
router.get('/integration/:appId', ssoController.getIntegrationCode);

// POST /api/sso/test - Test SSO integration
router.post('/test', ssoController.testIntegration);

// GET /api/sso/apps - Get user's SSO-enabled apps
router.get('/apps', ssoController.getUserApps);

module.exports = router;
