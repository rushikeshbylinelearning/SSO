const { body, param, query } = require('express-validator');
const validator = require('validator');

// Auth validation rules
const validateRegistration = [
  body('employeeId')
    .optional()
    .trim()
    .isLength({ min: 3, max: 20 })
    .withMessage('Employee ID must be between 3 and 20 characters')
    .matches(/^[A-Z0-9]+$/)
    .withMessage('Employee ID must contain only uppercase letters and numbers'),
  body('name')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Name must be between 2 and 50 characters'),
  body('email')
    .isEmail()
    .withMessage('Please provide a valid email')
    .customSanitizer(value => (value ? validator.normalizeEmail(value) : value)),
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long'),
  body('role')
    .optional()
    .isIn(['admin', 'employee'])
    .withMessage('Role must be either admin or employee'),
  body('department')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Department name cannot exceed 50 characters'),
  body('position')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Position cannot exceed 50 characters')
];

const validateLogin = [
  body('email')
    .isEmail()
    .withMessage('Please provide a valid email')
    .customSanitizer(value => (value ? validator.normalizeEmail(value) : value)),
  body('password')
    .notEmpty()
    .withMessage('Password is required')
];

const validateProfileUpdate = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Name must be between 2 and 50 characters'),
  body('department')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Department name cannot exceed 50 characters'),
  body('position')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Position cannot exceed 50 characters'),
  body('avatar')
    .optional()
    .isURL()
    .withMessage('Avatar must be a valid URL')
];

const validatePasswordChange = [
  body('currentPassword')
    .notEmpty()
    .withMessage('Current password is required'),
  body('newPassword')
    .isLength({ min: 6 })
    .withMessage('New password must be at least 6 characters long')
];

// User management validation
const validateUserCreate = [
  body('name')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Name must be between 2 and 50 characters'),
  body('email')
    .isEmail()
    .withMessage('Please provide a valid email')
    .customSanitizer(value => (value ? validator.normalizeEmail(value) : value)),
  body('password')
    .notEmpty()
    .withMessage('Password is required')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long'),
  body('role')
    .optional()
    .isIn(['admin', 'employee'])
    .withMessage('Role must be either admin or employee'),
  body('department')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Department name cannot exceed 50 characters'),
  body('position')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Position cannot exceed 50 characters'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean value')
];

const validateUserUpdate = [
  body('employeeId')
    .optional()
    .trim()
    .isLength({ min: 3, max: 20 })
    .withMessage('Employee ID must be between 3 and 20 characters')
    .matches(/^[A-Z0-9]+$/)
    .withMessage('Employee ID must contain only uppercase letters and numbers'),
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Name must be between 2 and 50 characters'),
  body('email')
    .optional()
    .isEmail()
    .withMessage('Please provide a valid email')
    .customSanitizer(value => (value ? validator.normalizeEmail(value) : value)),
  body('role')
    .optional()
    .isIn(['admin', 'employee'])
    .withMessage('Role must be either admin or employee'),
  body('department')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Department name cannot exceed 50 characters'),
  body('position')
    .optional()
    .trim()
    .isLength({ max: 50 })
    .withMessage('Position cannot exceed 50 characters'),
  // --- START OF CORRECTED CODE BLOCK ---
  // CORRECTED: Replaced the complex custom validator with a simpler, more robust rule.
  // .optional({ checkFalsy: true }) tells the validator to skip this rule if the password
  // is an empty string (''), null, or undefined. This is the correct way to handle
  // an optional password field during an update.
  body('password')
    .optional({ checkFalsy: true }) 
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters long'),
  // --- END OF CORRECTED CODE BLOCK ---
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean value')
];

// App validation rules
const validateApp = [
  body('name')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('App name must be between 2 and 50 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 200 })
    .withMessage('Description cannot exceed 200 characters'),
  body('iconUrl')
    .optional()
    .custom((value) => {
      if (value === '' || value === null || value === undefined) {
        return true; // Allow empty values
      }
      // Allow both full URLs and domain names
      return /^(https?:\/\/.+|[\w.-]+\.[\w.-]+)$/.test(value);
    })
    .withMessage('Icon URL must be a valid HTTP/HTTPS URL or domain name'),
  body('appUrl')
    .custom((value) => {
      // Allow both full URLs and domain names
      return /^(https?:\/\/.+|[\w.-]+\.[\w.-]+)$/.test(value);
    })
    .withMessage('App URL must be a valid HTTP/HTTPS URL or domain name'),
  body('ssoCallbackUrl')
    .optional()
    .matches(/^https?:\/\/.+/)
    .withMessage('SSO callback URL must be a valid HTTP/HTTPS URL'),
  body('rolesAllowed')
    .isArray({ min: 1 })
    .withMessage('At least one role must be specified')
    .custom((roles) => {
      const validRoles = ['admin', 'employee'];
      const invalidRoles = roles.filter(role => !validRoles.includes(role));
      if (invalidRoles.length > 0) {
        throw new Error(`Invalid roles: ${invalidRoles.join(', ')}`);
      }
      return true;
    }),
  body('category')
    .optional()
    .isIn(['productivity', 'communication', 'development', 'analytics', 'other'])
    .withMessage('Invalid category'),
  body('sortOrder')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Sort order must be a non-negative integer'),
  body('metadata')
    .optional()
    .isObject()
    .withMessage('Metadata must be an object')
];

const validateAppUpdate = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('App name must be between 2 and 50 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 200 })
    .withMessage('Description cannot exceed 200 characters'),
  body('iconUrl')
    .optional()
    .custom((value) => {
      if (value === '' || value === null || value === undefined) {
        return true; // Allow empty values
      }
      // Allow both full URLs and domain names
      return /^(https?:\/\/.+|[\w.-]+\.[\w.-]+)$/.test(value);
    })
    .withMessage('Icon URL must be a valid HTTP/HTTPS URL or domain name'),
  body('appUrl')
    .optional()
    .custom((value) => {
      // Allow both full URLs and domain names
      return /^(https?:\/\/.+|[\w.-]+\.[\w.-]+)$/.test(value);
    })
    .withMessage('App URL must be a valid HTTP/HTTPS URL or domain name'),
  body('ssoCallbackUrl')
    .optional()
    .matches(/^https?:\/\/.+/)
    .withMessage('SSO callback URL must be a valid HTTP/HTTPS URL'),
  body('rolesAllowed')
    .optional()
    .isArray({ min: 1 })
    .withMessage('At least one role must be specified')
    .custom((roles) => {
      const validRoles = ['admin', 'employee'];
      const invalidRoles = roles.filter(role => !validRoles.includes(role));
      if (invalidRoles.length > 0) {
        throw new Error(`Invalid roles: ${invalidRoles.join(', ')}`);
      }
      return true;
    }),
  body('category')
    .optional()
    .isIn(['productivity', 'communication', 'development', 'analytics', 'other'])
    .withMessage('Invalid category'),
  body('sortOrder')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Sort order must be a non-negative integer'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean value'),
  body('metadata')
    .optional()
    .isObject()
    .withMessage('Metadata must be an object')
];

// Query validation
const validateMongoId = [
  param('id')
    .isMongoId()
    .withMessage('Invalid ID format')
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
  query('search')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('Search term cannot exceed 100 characters')
];

module.exports = {
  validateRegistration,
  validateLogin,
  validateProfileUpdate,
  validatePasswordChange,
  validateUserCreate,
  validateUserUpdate,
  validateApp,
  validateAppUpdate,
  validateMongoId,
  validatePagination
};