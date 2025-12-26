const User = require('../models/User');
const App = require('../models/App');
const AppCredential = require('../models/AppCredential');
const { validationResult } = require('express-validator');

// GET /api/users - Get all users with pagination and search
exports.getUsers = async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 10, 
      search = '', 
      role = '', 
      isActive = '',
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    // Build filter object
    const filter = {};
    
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { department: { $regex: search, $options: 'i' } },
        { position: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (role) {
      filter.role = role;
    }
    
    if (isActive !== '') {
      filter.isActive = isActive === 'true';
    }

    // Calculate skip for pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Build sort object
    const sort = {};
    sort[sortBy] = sortOrder === 'desc' ? -1 : 1;

    // Get users with pagination
    const users = await User.find(filter)
      .select('-passwordHash')
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit));

    // Get total count for pagination
    const totalUsers = await User.countDocuments(filter);
    const totalPages = Math.ceil(totalUsers / parseInt(limit));

    res.json({
      users,
      pagination: {
        currentPage: parseInt(page),
        totalPages,
        totalUsers,
        hasNextPage: parseInt(page) < totalPages,
        hasPrevPage: parseInt(page) > 1
      }
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/users/stats - Get user statistics
exports.getUserStats = async (req, res) => {
  try {
    const stats = await User.aggregate([
      {
        $group: {
          _id: null,
          totalUsers: { $sum: 1 },
          activeUsers: {
            $sum: { $cond: [{ $eq: ['$isActive', true] }, 1, 0] }
          },
          adminUsers: {
            $sum: { $cond: [{ $eq: ['$role', 'admin'] }, 1, 0] }
          },
          employeeUsers: {
            $sum: { $cond: [{ $eq: ['$role', 'employee'] }, 1, 0] }
          }
        }
      }
    ]);

    const departmentStats = await User.aggregate([
      { $match: { department: { $exists: true, $ne: null, $ne: '' } } },
      { $group: { _id: '$department', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    res.json({
      overview: stats[0] || {
        totalUsers: 0,
        activeUsers: 0,
        adminUsers: 0,
        employeeUsers: 0
      },
      departmentStats
    });
  } catch (error) {
    console.error('Error fetching user stats:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/users/:id - Get single user
exports.getUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('-passwordHash');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('Error fetching user:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/users - Create new user (Admin only)
exports.createUser = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.log('❌ User creation validation errors:', errors.array());
      console.log('📥 Request body:', req.body);
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const { name, email, password, role = 'employee', department, position, isActive } = req.body;

    // IMPORTANT: Save email exactly as typed (only lowercase, no normalization)
    // Email normalization removes dots from Gmail addresses, which we don't want
    const emailToSave = email.trim().toLowerCase();

    // Check if user already exists (using exact email match)
    const existingUser = await User.findOne({ email: emailToSave });
    if (existingUser) {
      return res.status(400).json({ message: 'User with this email already exists' });
    }

    // Generate employee ID if not provided
    let employeeId = null;
    if (role === 'admin') {
      // Find the highest existing admin employee ID
      const existingAdmins = await User.find({ 
        role: 'admin',
        employeeId: { $exists: true, $ne: null }
      }).sort({ employeeId: -1 });
      
      let nextNumber = 1;
      if (existingAdmins.length > 0) {
        const lastEmployeeId = existingAdmins[0].employeeId;
        const match = lastEmployeeId.match(/^ADM(\d+)$/);
        if (match) {
          nextNumber = parseInt(match[1]) + 1;
        }
      }
      employeeId = `ADM${String(nextNumber).padStart(3, '0')}`;
    } else {
      // Find the highest existing employee ID
      const existingEmployees = await User.find({ 
        role: 'employee',
        employeeId: { $exists: true, $ne: null }
      }).sort({ employeeId: -1 });
      
      let nextNumber = 1;
      if (existingEmployees.length > 0) {
        const lastEmployeeId = existingEmployees[0].employeeId;
        const match = lastEmployeeId.match(/^EMP(\d+)$/);
        if (match) {
          nextNumber = parseInt(match[1]) + 1;
        }
      }
      employeeId = `EMP${String(nextNumber).padStart(3, '0')}`;
    }

    // Create new user
    const user = new User({
      employeeId,
      name,
      email: emailToSave, // Save exactly as typed (lowercase only)
      passwordHash: password, // Will be hashed by pre-save middleware
      role,
      department,
      position,
      isActive: isActive !== undefined ? isActive : true
    });

    await user.save();

    // Return user data without password
    res.status(201).json(user.getPublicProfile());
  } catch (error) {
    console.error('Error creating user:', error);
    console.error('Error details:', error.message, error.stack);
    res.status(500).json({ 
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
};

// PUT /api/users/:id - Update user (Admin only)
exports.updateUser = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.log('❌ User update validation errors:', errors.array());
      console.log('📥 Request body:', req.body);
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const { name, email, role, department, position, password, isActive } = req.body;

    // IMPORTANT: Save email exactly as typed (only lowercase, no normalization)
    // Email normalization removes dots from Gmail addresses, which we don't want
    if (email && email !== user.email) {
      const emailToSave = email.trim().toLowerCase();
      const existingUser = await User.findOne({ 
        email: emailToSave, 
        _id: { $ne: req.params.id } 
      });
      if (existingUser) {
        return res.status(400).json({ message: 'User with this email already exists' });
      }
      user.email = emailToSave; // Save exactly as typed (lowercase only)
    }

    // Update fields if provided
    if (name !== undefined) user.name = name;
    if (role !== undefined) user.role = role;
    if (department !== undefined) user.department = department;
    if (position !== undefined) user.position = position;
    if (isActive !== undefined) user.isActive = isActive;
    if (password && password.trim() !== '') user.passwordHash = password; // Will be hashed by pre-save middleware

    await user.save();

    res.json(user.getPublicProfile());
  } catch (error) {
    console.error('Error updating user:', error);
    console.error('Error details:', error.message, error.stack);
    res.status(500).json({ 
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
};

// DELETE /api/users/:id - Delete user (Admin only)
exports.deleteUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Prevent admin from deleting themselves
    if (user._id.toString() === req.user.id) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }

    await User.findByIdAndDelete(req.params.id);
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/users/:id/toggle - Toggle user active status (Admin only)
exports.toggleUserStatus = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Prevent admin from deactivating themselves
    if (user._id.toString() === req.user.id) {
      return res.status(400).json({ message: 'Cannot deactivate your own account' });
    }

    user.isActive = !user.isActive;
    await user.save();
    
    res.json({ 
      message: `User ${user.isActive ? 'activated' : 'deactivated'} successfully`,
      user: user.getPublicProfile()
    });
  } catch (error) {
    console.error('Error toggling user status:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/users/bulk-delete - Bulk delete users (Admin only)
exports.bulkDeleteUsers = async (req, res) => {
  try {
    const { userIds } = req.body;

    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ message: 'User IDs array is required' });
    }

    // Prevent admin from deleting themselves
    if (userIds.includes(req.user.id)) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }

    const result = await User.deleteMany({ 
      _id: { $in: userIds } 
    });

    res.json({ 
      message: `${result.deletedCount} users deleted successfully`,
      deletedCount: result.deletedCount
    });
  } catch (error) {
    console.error('Error bulk deleting users:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/users/:userId/app-credentials - Create app credentials for a user (Admin only)
exports.createAppCredentials = async (req, res) => {
  try {
    const { userId } = req.params;
    const { appId, username, password, additionalData } = req.body;
    const createdBy = req.user.id;

    // Validate required fields
    if (!appId || !username || !password) {
      return res.status(400).json({ 
        message: 'App ID, username, and password are required',
        error: 'MISSING_REQUIRED_FIELDS'
      });
    }

    // Verify user exists
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify app exists and is accessible by user's role
    const app = await App.findById(appId);
    if (!app) {
      return res.status(404).json({ message: 'Application not found' });
    }

    if (!app.rolesAllowed.includes(user.role)) {
      return res.status(403).json({ 
        message: 'User does not have access to this application',
        error: 'ACCESS_DENIED'
      });
    }

    // Create credentials
    const credential = await AppCredential.createCredential(
      userId,
      appId,
      { username, password, additionalData },
      createdBy
    );

    // Populate the credential with app and user info
    await credential.populate([
      { path: 'user', select: 'name email employeeId' },
      { path: 'app', select: 'name appUrl' }
    ]);

    res.status(201).json({
      message: 'App credentials created successfully',
      credential: {
        _id: credential._id,
        user: credential.user,
        app: credential.app,
        isActive: credential.isActive,
        createdAt: credential.createdAt
      }
    });

  } catch (error) {
    console.error('Error creating app credentials:', error);
    
    // Handle duplicate credential error (from model check)
    if (error.message === 'Credential already exists for this user and app') {
      return res.status(409).json({ 
        message: 'Credentials already exist for this user and application. Please update the existing credentials instead.',
        error: 'CREDENTIAL_EXISTS',
        code: 'DUPLICATE_CREDENTIAL'
      });
    }
    
    // Handle MongoDB duplicate key error (from unique index)
    if (error.code === 11000 || error.name === 'MongoServerError' || (error.message && error.message.includes('duplicate key'))) {
      return res.status(409).json({ 
        message: 'Credentials already exist for this user and application. Please update the existing credentials instead.',
        error: 'CREDENTIAL_EXISTS',
        code: 'DUPLICATE_CREDENTIAL'
      });
    }
    
    // Handle validation errors
    if (error.name === 'ValidationError') {
      return res.status(400).json({ 
        message: 'Validation error',
        error: 'VALIDATION_ERROR',
        details: error.message
      });
    }
    
    res.status(500).json({ 
      message: 'Server error',
      error: 'INTERNAL_ERROR'
    });
  }
};

// GET /api/users/:userId/app-credentials - Get user's app credentials (Admin only)
exports.getUserAppCredentials = async (req, res) => {
  try {
    const { userId } = req.params;

    // Verify user exists
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Get user's credentials
    const credentials = await AppCredential.getUserCredentials(userId);

    res.json({
      user: user.getPublicProfile(),
      credentials: credentials.map(cred => ({
        _id: cred._id,
        app: cred.app,
        isActive: cred.isActive,
        lastUsed: cred.lastUsed,
        createdAt: cred.createdAt
      })),
      totalCredentials: credentials.length,
      activeCredentials: credentials.filter(c => c.isActive).length
    });

  } catch (error) {
    console.error('Error getting user app credentials:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/users/:userId/app-credentials/:credentialId - Update app credentials (Admin only)
exports.updateAppCredentials = async (req, res) => {
  try {
    const { userId, credentialId } = req.params;
    const { username, password, additionalData, isActive } = req.body;
    const updatedBy = req.user.id;

    // Validate required fields
    if (!username || !password) {
      return res.status(400).json({ 
        message: 'Username and password are required',
        error: 'MISSING_REQUIRED_FIELDS'
      });
    }

    // Find and verify credential
    const credential = await AppCredential.findById(credentialId)
      .populate('user', 'name email employeeId')
      .populate('app', 'name appUrl');

    if (!credential) {
      return res.status(404).json({ message: 'Credential not found' });
    }

    if (credential.user._id.toString() !== userId) {
      return res.status(403).json({ 
        message: 'Credential does not belong to this user',
        error: 'ACCESS_DENIED'
      });
    }

    // Update credentials
    await AppCredential.updateCredential(
      credentialId,
      { username, password, additionalData },
      updatedBy
    );

    // Update active status if provided
    if (typeof isActive === 'boolean') {
      credential.isActive = isActive;
      await credential.save();
    }

    res.json({
      message: 'App credentials updated successfully',
      credential: {
        _id: credential._id,
        user: credential.user,
        app: credential.app,
        isActive: credential.isActive,
        updatedAt: credential.updatedAt
      }
    });

  } catch (error) {
    console.error('Error updating app credentials:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// DELETE /api/users/:userId/app-credentials/:credentialId - Delete app credentials (Admin only)
exports.deleteAppCredentials = async (req, res) => {
  try {
    const { userId, credentialId } = req.params;

    // Find and verify credential
    const credential = await AppCredential.findById(credentialId);

    if (!credential) {
      return res.status(404).json({ message: 'Credential not found' });
    }

    if (credential.user.toString() !== userId) {
      return res.status(403).json({ 
        message: 'Credential does not belong to this user',
        error: 'ACCESS_DENIED'
      });
    }

    // Delete credential
    await AppCredential.findByIdAndDelete(credentialId);

    res.json({
      message: 'App credentials deleted successfully'
    });

  } catch (error) {
    console.error('Error deleting app credentials:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/users/:userId/apps - Get user's accessible apps with credential status (Admin only)
exports.getUserApps = async (req, res) => {
  try {
    const { userId } = req.params;

    // Verify user exists
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Get apps accessible by user's role
    const apps = await App.findByRole(user.role);
    
    // Get user's credentials for these apps
    const credentials = await AppCredential.getUserCredentials(userId);
    
    // Create a map of app credentials for quick lookup
    const credentialMap = {};
    credentials.forEach(cred => {
      credentialMap[cred.app._id.toString()] = {
        credentialId: cred._id,
        hasCredentials: true,
        lastUsed: cred.lastUsed,
        isActive: cred.isActive
      };
    });

    // Enhance apps with credential information
    const appsWithCredentials = apps.map(app => ({
      ...app.toObject(),
      hasCredentials: credentialMap[app._id.toString()]?.hasCredentials || false,
      credentialId: credentialMap[app._id.toString()]?.credentialId || null,
      credentialStatus: credentialMap[app._id.toString()]?.isActive ? 'active' : 'none',
      lastUsed: credentialMap[app._id.toString()]?.lastUsed || null
    }));

    res.json({
      user: user.getPublicProfile(),
      apps: appsWithCredentials,
      totalApps: appsWithCredentials.length,
      appsWithCredentials: appsWithCredentials.filter(app => app.hasCredentials).length
    });

  } catch (error) {
    console.error('Error getting user apps:', error);
    res.status(500).json({ message: 'Server error' });
  }
};