import { io } from 'socket.io-client';

class WebSocketManager {
  constructor() {
    this.socket = null;
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 1000;
    this.listeners = new Map();
  }

  connect(token) {
    if (this.socket && this.isConnected) {
      return;
    }

    // Use VITE_WS_URL if set, otherwise fallback based on environment
    let socketUrl;
    if (import.meta.env.VITE_WS_URL) {
      socketUrl = import.meta.env.VITE_WS_URL;
    } else if (import.meta.env.DEV) {
      socketUrl = 'http://localhost:3003';
    } else if (import.meta.env.VITE_SSO_PORTAL_URL) {
      // Convert HTTPS to WSS for WebSocket
      socketUrl = import.meta.env.VITE_SSO_PORTAL_URL.replace('https://', 'wss://').replace('http://', 'ws://');
    } else {
      socketUrl = 'wss://sso.bylinelms.com';
    }

    this.socket = io(socketUrl, {
      auth: {
        token: token
      },
      transports: ['websocket', 'polling'],
      timeout: 20000,
      forceNew: true
    });

    this.setupEventListeners();
  }

  setupEventListeners() {
    if (!this.socket) return;

    this.socket.on('connect', () => {
      console.log('🔌 WebSocket connected');
      this.isConnected = true;
      this.reconnectAttempts = 0;
      this.emit('connected');
    });

    this.socket.on('disconnect', (reason) => {
      console.log('🔌 WebSocket disconnected:', reason);
      this.isConnected = false;
      this.emit('disconnected', reason);
      
      // Attempt to reconnect if not manually disconnected
      if (reason !== 'io client disconnect' && this.reconnectAttempts < this.maxReconnectAttempts) {
        this.attemptReconnect();
      }
    });

    this.socket.on('connect_error', (error) => {
      console.error('🔌 WebSocket connection error:', error);
      this.emit('error', error);
    });

    this.socket.on('new_notification', (notification) => {
      console.log('📢 New notification received:', notification);
      this.emit('new_notification', notification);
    });

    this.socket.on('notification_updated', (data) => {
      console.log('📢 Notification updated:', data);
      this.emit('notification_updated', data);
    });

    this.socket.on('error', (error) => {
      console.error('🔌 WebSocket error:', error);
      this.emit('error', error);
    });
  }

  attemptReconnect() {
    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);
    
    console.log(`🔌 Attempting to reconnect in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
    
    setTimeout(() => {
      if (this.socket && !this.isConnected) {
        this.socket.connect();
      }
    }, delay);
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.isConnected = false;
    }
  }

  // Event listener management
  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
  }

  off(event, callback) {
    if (this.listeners.has(event)) {
      const callbacks = this.listeners.get(event);
      const index = callbacks.indexOf(callback);
      if (index > -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  emit(event, data) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`Error in WebSocket event listener for ${event}:`, error);
        }
      });
    }
  }

  // Notification-specific methods
  markNotificationAsRead(notificationId) {
    if (this.socket && this.isConnected) {
      this.socket.emit('notification_read', { notificationId });
    }
  }

  // Connection status
  getConnectionStatus() {
    return {
      connected: this.isConnected,
      reconnectAttempts: this.reconnectAttempts,
      socketId: this.socket?.id
    };
  }
}

// Create singleton instance
const webSocketManager = new WebSocketManager();

export default webSocketManager;

