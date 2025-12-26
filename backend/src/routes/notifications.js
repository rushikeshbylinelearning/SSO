const express = require('express');
const router = express.Router();
const { 
  createNotification,
  getNotifications,
  getRecentNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  getNotificationStats,
  getAllNotifications
} = require('../controllers/notificationsController');
const { protect, requireAdmin } = require('../middleware/auth');
const { notificationAuth } = require('../middleware/notificationAuth');
const { auditMiddleware } = require('../middleware/auditLog');
const { body, param, query } = require('express-validator');

// Validation middleware
const validateNotification = [
  body('title')
    .trim()
    .isLength({ min: 1, max: 200 })
    .withMessage('Title must be between 1 and 200 characters'),
  body('message')
    .trim()
    .isLength({ min: 1, max: 1000 })
    .withMessage('Message must be between 1 and 1000 characters'),
  body('type')
    .optional()
    .isIn(['info', 'warning', 'error', 'success'])
    .withMessage('Type must be one of: info, warning, error, success'),
  body('link')
    .optional()
    .isURL()
    .withMessage('Link must be a valid URL')
];

const validateNotificationId = [
  param('id')
    .isMongoId()
    .withMessage('Invalid notification ID')
];

const validatePagination = [
  query('page')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Page must be a positive integer'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be between 1 and 100'),
  query('type')
    .optional()
    .isIn(['info', 'warning', 'error', 'success'])
    .withMessage('Invalid notification type'),
  query('read')
    .optional()
    .isBoolean()
    .withMessage('Read must be a boolean value'),
  query('sortBy')
    .optional()
    .isIn(['createdAt', 'title', 'type', 'read'])
    .withMessage('Invalid sort field'),
  query('sortOrder')
    .optional()
    .isIn(['asc', 'desc'])
    .withMessage('Sort order must be asc or desc')
];

// Public routes (for apps to send notifications)
router.post('/', 
  notificationAuth,
  validateNotification,
  auditMiddleware.notificationCreate,
  createNotification
);

// Protected routes (for users to manage their notifications)
router.get('/',
  protect,
  validatePagination,
  getNotifications
);

router.get('/recent',
  protect,
  getRecentNotifications
);

router.get('/stats',
  protect,
  getNotificationStats
);

router.patch('/:id/read',
  protect,
  validateNotificationId,
  markAsRead
);

router.patch('/mark-all-read',
  protect,
  markAllAsRead
);

router.delete('/:id',
  protect,
  validateNotificationId,
  deleteNotification
);

// Admin routes
router.get('/admin/all',
  protect,
  requireAdmin,
  validatePagination,
  getAllNotifications
);

module.exports = router;
