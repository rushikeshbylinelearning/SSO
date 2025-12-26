const Notification = require('../models/Notification');
const App = require('../models/App');
const User = require('../models/User');
const { validationResult } = require('express-validator');

// POST /api/notifications - Create a new notification
exports.createNotification = async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { title, message, type = 'info', link } = req.body;
    
    // Get user and app info from the authenticated request
    const userId = req.user.id;
    const appId = req.app.id;
    const appName = req.app.name;

    // Verify the app exists and is active
    const app = await App.findById(appId);
    if (!app || !app.isActive) {
      return res.status(404).json({
        message: 'App not found or inactive',
        error: 'APP_NOT_FOUND'
      });
    }

    // Verify the user exists and is active
    const user = await User.findById(userId);
    if (!user || !user.isActive) {
      return res.status(404).json({
        message: 'User not found or inactive',
        error: 'USER_NOT_FOUND'
      });
    }

    // Create the notification
    const notification = new Notification({
      appId,
      appName: app.name,
      userId,
      title,
      message,
      type,
      link
    });

    await notification.save();

    console.log(`📢 Notification created: ${title} for user ${user.name} from app ${app.name}`);

    // Emit real-time update if WebSocket is available
    if (req.app.get('io')) {
      req.app.get('io').to(`user_${userId}`).emit('new_notification', {
        id: notification._id,
        appName: app.name,
        title,
        message,
        type,
        link,
        createdAt: notification.createdAt
      });
    }

    res.status(201).json({
      message: 'Notification created successfully',
      notification: notification.toJSON()
    });

  } catch (error) {
    console.error('Error creating notification:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'NOTIFICATION_CREATE_ERROR'
    });
  }
};

// GET /api/notifications - Get all notifications for the logged-in user
exports.getNotifications = async (req, res) => {
  try {
    const userId = req.user.id;
    const { 
      page = 1, 
      limit = 20, 
      type, 
      appId, 
      read,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    // Build query
    const query = { userId };
    
    if (type) {
      query.type = type;
    }
    
    if (appId) {
      query.appId = appId;
    }
    
    if (read !== undefined) {
      query.read = read === 'true';
    }

    // Build sort object
    const sort = {};
    sort[sortBy] = sortOrder === 'desc' ? -1 : 1;

    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Execute query with pagination
    const notifications = await Notification.find(query)
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit))
      .populate('appId', 'name appUrl')
      .lean();

    // Get total count for pagination
    const total = await Notification.countDocuments(query);

    // Get unread count
    const unreadCount = await Notification.getUnreadCount(userId);

    res.json({
      notifications,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      },
      unreadCount
    });

  } catch (error) {
    console.error('Error fetching notifications:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'NOTIFICATIONS_FETCH_ERROR'
    });
  }
};

// GET /api/notifications/recent - Get recent notifications (for dropdown)
exports.getRecentNotifications = async (req, res) => {
  try {
    const userId = req.user.id;
    const limit = parseInt(req.query.limit) || 10;

    const notifications = await Notification.getRecentNotifications(userId, limit);
    const unreadCount = await Notification.getUnreadCount(userId);

    res.json({
      notifications,
      unreadCount
    });

  } catch (error) {
    console.error('Error fetching recent notifications:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'RECENT_NOTIFICATIONS_FETCH_ERROR'
    });
  }
};

// PATCH /api/notifications/:id/read - Mark a notification as read
exports.markAsRead = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const notification = await Notification.findOne({ _id: id, userId });
    
    if (!notification) {
      return res.status(404).json({
        message: 'Notification not found',
        error: 'NOTIFICATION_NOT_FOUND'
      });
    }

    await notification.markAsRead();

    console.log(`📖 Notification marked as read: ${notification.title} for user ${req.user.name}`);

    res.json({
      message: 'Notification marked as read',
      notification: notification.toJSON()
    });

  } catch (error) {
    console.error('Error marking notification as read:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'NOTIFICATION_MARK_READ_ERROR'
    });
  }
};

// PATCH /api/notifications/mark-all-read - Mark all notifications as read
exports.markAllAsRead = async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await Notification.markAllAsRead(userId);

    console.log(`📖 All notifications marked as read for user ${req.user.name} (${result.modifiedCount} notifications)`);

    res.json({
      message: 'All notifications marked as read',
      modifiedCount: result.modifiedCount
    });

  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'NOTIFICATIONS_MARK_ALL_READ_ERROR'
    });
  }
};

// DELETE /api/notifications/:id - Delete a notification
exports.deleteNotification = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const notification = await Notification.findOneAndDelete({ _id: id, userId });
    
    if (!notification) {
      return res.status(404).json({
        message: 'Notification not found',
        error: 'NOTIFICATION_NOT_FOUND'
      });
    }

    console.log(`🗑️ Notification deleted: ${notification.title} for user ${req.user.name}`);

    res.json({
      message: 'Notification deleted successfully'
    });

  } catch (error) {
    console.error('Error deleting notification:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'NOTIFICATION_DELETE_ERROR'
    });
  }
};

// GET /api/notifications/stats - Get notification statistics
exports.getNotificationStats = async (req, res) => {
  try {
    const userId = req.user.id;

    const stats = await Notification.aggregate([
      { $match: { userId: userId } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          unread: { $sum: { $cond: [{ $eq: ['$read', false] }, 1, 0] } },
          byType: {
            $push: {
              type: '$type',
              read: '$read'
            }
          },
          byApp: {
            $push: {
              appId: '$appId',
              appName: '$appName',
              read: '$read'
            }
          }
        }
      }
    ]);

    if (stats.length === 0) {
      return res.json({
        total: 0,
        unread: 0,
        byType: {},
        byApp: {}
      });
    }

    const result = stats[0];
    
    // Process by type
    const byType = {};
    result.byType.forEach(item => {
      if (!byType[item.type]) {
        byType[item.type] = { total: 0, unread: 0 };
      }
      byType[item.type].total++;
      if (!item.read) byType[item.type].unread++;
    });

    // Process by app
    const byApp = {};
    result.byApp.forEach(item => {
      const key = `${item.appName} (${item.appId})`;
      if (!byApp[key]) {
        byApp[key] = { total: 0, unread: 0 };
      }
      byApp[key].total++;
      if (!item.read) byApp[key].unread++;
    });

    res.json({
      total: result.total,
      unread: result.unread,
      byType,
      byApp
    });

  } catch (error) {
    console.error('Error fetching notification stats:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'NOTIFICATION_STATS_ERROR'
    });
  }
};

// Admin endpoints
// GET /api/notifications/admin/all - Get all notifications (admin only)
exports.getAllNotifications = async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 50, 
      userId, 
      appId, 
      type, 
      read,
      startDate,
      endDate
    } = req.query;

    // Build query
    const query = {};
    
    if (userId) {
      query.userId = userId;
    }
    
    if (appId) {
      query.appId = appId;
    }
    
    if (type) {
      query.type = type;
    }
    
    if (read !== undefined) {
      query.read = read === 'true';
    }

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Execute query with pagination
    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .populate('appId', 'name appUrl')
      .populate('userId', 'name email role')
      .lean();

    // Get total count for pagination
    const total = await Notification.countDocuments(query);

    res.json({
      notifications,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });

  } catch (error) {
    console.error('Error fetching all notifications:', error);
    res.status(500).json({
      message: 'Internal server error',
      error: 'ALL_NOTIFICATIONS_FETCH_ERROR'
    });
  }
};

