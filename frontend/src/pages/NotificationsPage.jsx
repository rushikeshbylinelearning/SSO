import React, { useState, useEffect } from 'react';
import { 
  BellIcon,
  CheckIcon,
  XMarkIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  ExclamationCircleIcon,
  ArrowTopRightOnSquareIcon,
  FunnelIcon,
  MagnifyingGlassIcon,
  TrashIcon
} from '@heroicons/react/24/outline';
import api from '../utils/api';
import { useAuth } from '../context/AuthContext';

const NotificationsPage = () => {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    pages: 0
  });
  const [unreadCount, setUnreadCount] = useState(0);
  const [filters, setFilters] = useState({
    type: '',
    appId: '',
    read: '',
    search: ''
  });
  const [selectedNotifications, setSelectedNotifications] = useState(new Set());
  const [bulkAction, setBulkAction] = useState('');
  const { user } = useAuth();

  // Fetch notifications
  const fetchNotifications = async (page = 1) => {
    if (!user) return;
    
    try {
      setLoading(true);
      setError(null);
      
      const params = new URLSearchParams({
        page: page.toString(),
        limit: pagination.limit.toString(),
        sortBy: 'createdAt',
        sortOrder: 'desc'
      });

      // Add filters
      if (filters.type) params.append('type', filters.type);
      if (filters.appId) params.append('appId', filters.appId);
      if (filters.read !== '') params.append('read', filters.read);
      if (filters.search) params.append('search', filters.search);

      const response = await api.get(`/notifications?${params}`);
      setNotifications(response.data.notifications || []);
      setPagination(response.data.pagination || pagination);
      setUnreadCount(response.data.unreadCount || 0);
    } catch (err) {
      console.error('Error fetching notifications:', err);
      setError('Failed to load notifications');
    } finally {
      setLoading(false);
    }
  };

  // Mark notification as read
  const markAsRead = async (notificationId) => {
    try {
      await api.patch(`/notifications/${notificationId}/read`);
      setNotifications(prev => 
        prev.map(notif => 
          notif.id === notificationId 
            ? { ...notif, read: true }
            : notif
        )
      );
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (err) {
      console.error('Error marking notification as read:', err);
    }
  };

  // Mark all as read
  const markAllAsRead = async () => {
    try {
      await api.patch('/notifications/mark-all-read');
      setNotifications(prev => 
        prev.map(notif => ({ ...notif, read: true }))
      );
      setUnreadCount(0);
    } catch (err) {
      console.error('Error marking all notifications as read:', err);
    }
  };

  // Delete notification
  const deleteNotification = async (notificationId) => {
    try {
      await api.delete(`/notifications/${notificationId}`);
      setNotifications(prev => prev.filter(notif => notif.id !== notificationId));
      setSelectedNotifications(prev => {
        const newSet = new Set(prev);
        newSet.delete(notificationId);
        return newSet;
      });
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  // Bulk actions
  const handleBulkAction = async () => {
    if (selectedNotifications.size === 0 || !bulkAction) return;

    try {
      if (bulkAction === 'mark-read') {
        for (const id of selectedNotifications) {
          await api.patch(`/notifications/${id}/read`);
        }
        setNotifications(prev => 
          prev.map(notif => 
            selectedNotifications.has(notif.id) 
              ? { ...notif, read: true }
              : notif
          )
        );
      } else if (bulkAction === 'delete') {
        for (const id of selectedNotifications) {
          await api.delete(`/notifications/${id}`);
        }
        setNotifications(prev => 
          prev.filter(notif => !selectedNotifications.has(notif.id))
        );
      }
      
      setSelectedNotifications(new Set());
      setBulkAction('');
    } catch (err) {
      console.error('Error performing bulk action:', err);
    }
  };

  // Handle filter change
  const handleFilterChange = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }));
    setPagination(prev => ({ ...prev, page: 1 }));
  };

  // Get icon for notification type
  const getNotificationIcon = (type) => {
    switch (type) {
      case 'error':
        return <ExclamationCircleIcon className="w-5 h-5 text-red-500" />;
      case 'warning':
        return <ExclamationTriangleIcon className="w-5 h-5 text-yellow-500" />;
      case 'success':
        return <CheckIcon className="w-5 h-5 text-green-500" />;
      default:
        return <InformationCircleIcon className="w-5 h-5 text-blue-500" />;
    }
  };

  // Format time ago
  const formatTimeAgo = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now - date) / 1000);

    if (diffInSeconds < 60) return 'Just now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
    if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d ago`;
    
    return date.toLocaleDateString();
  };

  // Handle checkbox change
  const handleCheckboxChange = (notificationId, checked) => {
    setSelectedNotifications(prev => {
      const newSet = new Set(prev);
      if (checked) {
        newSet.add(notificationId);
      } else {
        newSet.delete(notificationId);
      }
      return newSet;
    });
  };

  // Select all notifications
  const selectAll = () => {
    setSelectedNotifications(new Set(notifications.map(n => n.id)));
  };

  // Clear selection
  const clearSelection = () => {
    setSelectedNotifications(new Set());
  };

  // Effects
  useEffect(() => {
    fetchNotifications(1);
  }, [user, filters]);

  useEffect(() => {
    if (selectedNotifications.size === 0) {
      setBulkAction('');
    }
  }, [selectedNotifications]);

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">Access Denied</h1>
          <p className="text-gray-600">Please log in to view notifications.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-lightGray py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold text-darkText flex items-center">
                <BellIcon className="w-8 h-8 mr-3 text-primary" />
                Notifications
              </h1>
              <p className="text-gray-600 mt-2">
                Manage your notifications from all connected applications
              </p>
            </div>
            
            <div className="flex items-center space-x-4">
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="flex items-center space-x-2 px-4 py-2 bg-gradient-red text-white rounded-xl hover:shadow-red transition-all duration-300 font-semibold"
                >
                  <CheckIcon className="w-4 h-4" />
                  <span>Mark all read</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white rounded-2xl shadow-soft border-2 border-gray-100 hover:border-primary/10 p-6 mb-6 transition-all duration-300">
          <div className="flex items-center space-x-4 mb-4">
            <FunnelIcon className="w-5 h-5 text-primary" />
            <h3 className="text-lg font-bold text-darkText">Filters</h3>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Type
              </label>
              <select
                value={filters.type}
                onChange={(e) => handleFilterChange('type', e.target.value)}
                className="w-full px-3 py-2 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary transition-all hover:border-gray-300"
              >
                <option value="">All types</option>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="error">Error</option>
                <option value="success">Success</option>
              </select>
            </div>
            
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Status
              </label>
              <select
                value={filters.read}
                onChange={(e) => handleFilterChange('read', e.target.value)}
                className="w-full px-3 py-2 border-2 border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary transition-all hover:border-gray-300"
              >
                <option value="">All</option>
                <option value="false">Unread</option>
                <option value="true">Read</option>
              </select>
            </div>
            
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Search
              </label>
              <div className="relative">
                <MagnifyingGlassIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={filters.search}
                  onChange={(e) => handleFilterChange('search', e.target.value)}
                  placeholder="Search notifications..."
                  className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            
            <div className="flex items-end">
              <button
                onClick={() => setFilters({ type: '', appId: '', read: '', search: '' })}
                className="w-full px-4 py-2 text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
              >
                Clear filters
              </button>
            </div>
          </div>
        </div>

        {/* Bulk Actions */}
        {selectedNotifications.size > 0 && (
          <div className="bg-gradient-red-light border-2 border-primary/20 rounded-2xl p-4 mb-6 shadow-soft">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-4">
                <span className="text-sm font-bold text-primary">
                  {selectedNotifications.size} notification{selectedNotifications.size !== 1 ? 's' : ''} selected
                </span>
                <button
                  onClick={clearSelection}
                  className="text-sm text-primary hover:text-primary-dark font-medium"
                >
                  Clear selection
                </button>
              </div>
              
              <div className="flex items-center space-x-2">
                <select
                  value={bulkAction}
                  onChange={(e) => setBulkAction(e.target.value)}
                  className="px-3 py-1 border-2 border-primary/20 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary transition-all"
                >
                  <option value="">Select action</option>
                  <option value="mark-read">Mark as read</option>
                  <option value="delete">Delete</option>
                </select>
                <button
                  onClick={handleBulkAction}
                  disabled={!bulkAction}
                  className="px-4 py-1 bg-gradient-red text-white rounded-xl text-sm hover:shadow-red disabled:opacity-50 disabled:cursor-not-allowed font-semibold transition-all duration-300"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Notifications List */}
        <div className="bg-white rounded-2xl shadow-soft border-2 border-gray-100 hover:border-primary/10 transition-all duration-300">
          {loading ? (
            <div className="p-8 text-center text-gray-500">
              Loading notifications...
            </div>
          ) : error ? (
            <div className="p-8 text-center text-red-500">
              {error}
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-8 text-center text-gray-500">
              <BellIcon className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <h3 className="text-lg font-medium text-gray-900 mb-2">No notifications</h3>
              <p className="text-gray-600">
                {Object.values(filters).some(f => f) 
                  ? 'No notifications match your current filters.'
                  : 'You don\'t have any notifications yet.'
                }
              </p>
            </div>
          ) : (
            <>
              {/* Select All */}
              <div className="p-4 border-b border-gray-200">
                <div className="flex items-center space-x-3">
                  <input
                    type="checkbox"
                    checked={selectedNotifications.size === notifications.length && notifications.length > 0}
                    onChange={(e) => e.target.checked ? selectAll() : clearSelection()}
                    className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  />
                  <span className="text-sm text-gray-600">
                    Select all ({notifications.length} notifications)
                  </span>
                </div>
              </div>

              {/* Notifications */}
              <div className="divide-y divide-gray-100">
                {notifications.map((notification) => (
                  <div
                    key={notification.id}
                    className={`p-6 hover:bg-primary-light transition-colors border-l-4 ${
                      !notification.read ? 'bg-gradient-red-light border-primary' : 'border-transparent'
                    }`}
                  >
                    <div className="flex items-start space-x-4">
                      <input
                        type="checkbox"
                        checked={selectedNotifications.has(notification.id)}
                        onChange={(e) => handleCheckboxChange(notification.id, e.target.checked)}
                        className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500 mt-1"
                      />
                      
                      <div className="flex-shrink-0 mt-1">
                        {getNotificationIcon(notification.type)}
                      </div>
                      
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <div className="flex items-center space-x-2 mb-2">
                              <h3 className="text-lg font-medium text-gray-900">
                                {notification.title}
                              </h3>
                              {!notification.read && (
                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-bold bg-primary text-white shadow-red">
                                  New
                                </span>
                              )}
                            </div>
                            
                            <p className="text-gray-600 mb-3">
                              {notification.message}
                            </p>
                            
                            <div className="flex items-center justify-between">
                              <div className="flex items-center space-x-4 text-sm text-gray-500">
                                <span className="font-medium">{notification.appName}</span>
                                <span>•</span>
                                <span>{formatTimeAgo(notification.createdAt)}</span>
                                <span>•</span>
                                <span className="capitalize">{notification.type}</span>
                              </div>
                              
                              <div className="flex items-center space-x-2">
                                {notification.link && (
                                  <a
                                    href={notification.link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center space-x-1 text-primary hover:text-primary-dark text-sm font-medium"
                                  >
                                    <ArrowTopRightOnSquareIcon className="w-4 h-4" />
                                    <span>Open</span>
                                  </a>
                                )}
                                
                                {!notification.read && (
                                  <button
                                    onClick={() => markAsRead(notification.id)}
                                    className="inline-flex items-center space-x-1 text-primary hover:text-primary-dark text-sm font-medium"
                                  >
                                    <CheckIcon className="w-4 h-4" />
                                    <span>Mark read</span>
                                  </button>
                                )}
                                
                                <button
                                  onClick={() => deleteNotification(notification.id)}
                                  className="inline-flex items-center space-x-1 text-primary hover:text-primary-dark text-sm font-medium"
                                >
                                  <TrashIcon className="w-4 h-4" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              {pagination.pages > 1 && (
                <div className="p-4 border-t border-gray-200">
                  <div className="flex items-center justify-between">
                    <div className="text-sm text-gray-700">
                      Showing {((pagination.page - 1) * pagination.limit) + 1} to{' '}
                      {Math.min(pagination.page * pagination.limit, pagination.total)} of{' '}
                      {pagination.total} notifications
                    </div>
                    
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => fetchNotifications(pagination.page - 1)}
                        disabled={pagination.page <= 1}
                        className="px-3 py-1 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Previous
                      </button>
                      
                      <span className="px-3 py-1 text-sm text-gray-700">
                        Page {pagination.page} of {pagination.pages}
                      </span>
                      
                      <button
                        onClick={() => fetchNotifications(pagination.page + 1)}
                        disabled={pagination.page >= pagination.pages}
                        className="px-3 py-1 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default NotificationsPage;
