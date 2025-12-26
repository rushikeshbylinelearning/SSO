const express = require('express');
const router = express.Router();
const { 
  getUsers, 
  getUserStats, 
  getUser, 
  createUser, 
  updateUser, 
  deleteUser, 
  toggleUserStatus, 
  bulkDeleteUsers,
  createAppCredentials,
  getUserAppCredentials,
  updateAppCredentials,
  deleteAppCredentials,
  getUserApps
} = require('../controllers/userController');
const { protect, requireAdmin } = require('../middleware/auth');
const { 
  validateUserCreate,
  validateUserUpdate, 
  validateMongoId, 
  validatePagination 
} = require('../middleware/validation');
const { auditMiddleware } = require('../middleware/auditLog');

// All user routes should be protected and admin-only
router.use(protect, requireAdmin);

// User management routes
router.get('/', validatePagination, getUsers);
router.get('/stats', getUserStats);
router.get('/:id', validateMongoId, getUser);
router.post('/', validateUserCreate, auditMiddleware.userRegister, createUser);
router.put('/:id', validateMongoId, validateUserUpdate, auditMiddleware.userUpdate, updateUser);
router.delete('/:id', validateMongoId, auditMiddleware.userDelete, deleteUser);
router.put('/:id/toggle', validateMongoId, 
  (req, res, next) => {
    // Determine if this is activate or deactivate based on current status
    const middleware = req.body.isActive ? auditMiddleware.userActivate : auditMiddleware.userDeactivate;
    return middleware(req, res, next);
  }, 
  toggleUserStatus);

// Bulk operations
router.post('/bulk-delete', bulkDeleteUsers);

// App credential management routes
router.get('/:userId/app-credentials', validateMongoId, getUserAppCredentials);
router.post('/:userId/app-credentials', validateMongoId, createAppCredentials);
router.put('/:userId/app-credentials/:credentialId', validateMongoId, updateAppCredentials);
router.delete('/:userId/app-credentials/:credentialId', validateMongoId, deleteAppCredentials);
router.get('/:userId/apps', validateMongoId, getUserApps);

module.exports = router;