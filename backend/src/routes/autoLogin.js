const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const autoLoginController = require('../controllers/autoLoginController');

// Test route (no auth required)
router.get('/test', (req, res) => {
  res.json({ message: 'Auto-login routes are working!', timestamp: new Date().toISOString() });
});

// Simple test route
router.get('/ping', (req, res) => {
  res.json({ message: 'Pong!', timestamp: new Date().toISOString() });
});

// All auto-login routes require authentication
router.use(protect);

// POST /api/auto-login/launch/:appId - Launch app with backend auto-login
router.post('/launch/:appId', autoLoginController.launchApp.bind(autoLoginController));

// POST /api/auto-login - Get credentials for an app (without launching)
router.post('/', autoLoginController.getCredentials.bind(autoLoginController));

module.exports = router;
