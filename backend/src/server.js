const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const csurf = require('csurf');
const compression = require('compression');
const morgan = require('morgan');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const { 
  securityMiddleware, 
  httpsEnforcement, 
  securityHeaders, 
  sanitizeRequest, 
  securityLogging 
} = require('./middleware/security');

const authRoutes = require('./routes/auth');
const appsRoutes = require('./routes/apps');
const usersRoutes = require('./routes/users');
const notificationsRoutes = require('./routes/notifications');
const ssoRoutes = require('./routes/sso');
const autoLoginRoutes = require('./routes/autoLogin');
const jwksRoutes = require('./routes/jwks');

const app = express();
const server = http.createServer(app);

// Trust proxy for accurate IP addresses behind reverse proxy
app.set('trust proxy', 1);

// Create logs directory if it doesn't exist
const logsDir = path.join(__dirname, '../../logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

// Security middleware to mask sensitive data in logs
app.use((req, res, next) => {
  // Mask JWT tokens in request body and query parameters
  if (req.body) {
    const maskedBody = { ...req.body };
    if (maskedBody.sso_token) maskedBody.sso_token = '[MASKED]';
    if (maskedBody.token) maskedBody.token = '[MASKED]';
    if (maskedBody.password) maskedBody.password = '[MASKED]';
    req.maskedBody = maskedBody;
  }
  
  if (req.query) {
    const maskedQuery = { ...req.query };
    if (maskedQuery.sso_token) maskedQuery.sso_token = '[MASKED]';
    if (maskedQuery.token) maskedQuery.token = '[MASKED]';
    req.maskedQuery = maskedQuery;
  }
  
  next();
});

// Logging middleware
if (process.env.NODE_ENV === 'production') {
  // Production logging to file
  const accessLogStream = fs.createWriteStream(path.join(logsDir, 'access.log'), { flags: 'a' });
  app.use(morgan('combined', { stream: accessLogStream }));
} else {
  // Development logging to console
  app.use(morgan('dev'));
}

// Compression middleware
app.use(compression());

// Apply security middleware
securityMiddleware(app);
httpsEnforcement(app);
securityHeaders(app);
sanitizeRequest(app);
securityLogging(app);

// Enhanced rate limiting configuration
const windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000; // 15 minutes
const maxRequests = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || (process.env.NODE_ENV === 'production' ? 100 : 1000);

const limiter = rateLimit({
  windowMs,
  max: maxRequests,
  message: {
    error: 'Too many requests from this IP, please try again later.',
    retryAfter: Math.ceil(windowMs / 1000)
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: process.env.NODE_ENV === 'development',
  keyGenerator: (req) => {
    // Use user ID if authenticated, otherwise IP
    return req.user?.id || req.ip;
  },
  handler: (req, res) => {
    const logMessage = `Rate limit exceeded for ${req.ip} (${req.user?.id || 'anonymous'}) on ${req.path}`;
    console.warn(logMessage);
    
    // Log to file in production
    if (process.env.NODE_ENV === 'production') {
      const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
      errorLogStream.write(`${new Date().toISOString()} - ${logMessage}\n`);
    }
    
    res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
    res.status(429).json({ 
      error: 'Rate limit exceeded. Please wait before making more requests.',
      retryAfter: Math.ceil(windowMs / 1000)
    });
  }
});

// Login-specific rate limiting

// Apply rate limiting
if (process.env.NODE_ENV === 'production') {
  app.use('/api/', limiter);
} else {
  // In development, rate limiting is completely disabled
  console.log('Rate limiting disabled in development mode');
}


// --- START OF CORRECTED CODE BLOCK ---

// CORS configuration
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
const CORS_ORIGINS = process.env.CORS_ORIGINS ? 
  process.env.CORS_ORIGINS.split(',').map(origin => origin.trim()) : 
  process.env.NODE_ENV === 'development' ? [
    'http://localhost:5173', // AMS frontend
    'http://localhost:5175', // SSO frontend
    'http://localhost:3001', // AMS backend
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5175',
    'http://127.0.0.1:3001',
    'http://192.168.10.183:5173', // Network IP for development
    'http://192.168.1.100:5173',  // Common home network IP
    'http://10.0.0.100:5173'      // Common office network IP
  ] : [
    'https://sso.bylinelms.com',          // SSO portal
    'https://attendance.bylinelms.com',   // Byline People / Attendance
    'https://itmanagement.bylinelms.com', // IT Management
    'https://workflow.bylinelms.com'      // Workflow application
  ];

// Dynamic CORS origin function to support registered app URLs
const corsOriginFunction = async (origin, callback) => {
  // Allow requests with no origin (e.g., mobile apps, Postman)
  if (!origin) {
    return callback(null, true);
  }
  
  // Check if origin is in the predefined allowed list
  if (CORS_ORIGINS.includes(origin)) {
    return callback(null, true);
  }
  
  // In production, dynamically check registered app URLs from the database
  if (process.env.NODE_ENV === 'production') {
    try {
      const App = require('./models/App');
      
      // Fetch all active applications with only the URL fields for performance
      const apps = await App.find({ 
        isActive: true 
      }).select('appUrl ssoCallbackUrl');
      
      // Initialize a Set to store allowed origins
      const allowedOrigins = new Set();
      
      // Iterate over active applications
      for (const app of apps) {
        // Parse appUrl if valid
        if (app.appUrl) {
          try {
            const appUrlObj = new URL(app.appUrl);
            allowedOrigins.add(appUrlObj.origin);
          } catch (error) {
            // Invalid URL in database, skip silently
            console.warn(`Invalid appUrl in database for app ${app._id}: ${app.appUrl}`);
          }
        }
        
        // Parse ssoCallbackUrl if valid
        if (app.ssoCallbackUrl) {
          try {
            const callbackUrlObj = new URL(app.ssoCallbackUrl);
            allowedOrigins.add(callbackUrlObj.origin);
          } catch (error) {
            // Invalid URL in database, skip silently
            console.warn(`Invalid ssoCallbackUrl in database for app ${app._id}: ${app.ssoCallbackUrl}`);
          }
        }
      }
      
      // Check if the origin exists in our Set of allowed origins
      if (allowedOrigins.has(origin)) {
        return callback(null, true);
      }
    } catch (error) {
      console.warn('Error checking app URLs for CORS:', error.message);
    }
  }
  
  // If not found in any list, reject the origin
  return callback(new Error('Not allowed by CORS'));
};

const corsOptions = {
  origin: corsOriginFunction,
  credentials: true, // Allows cookies to be sent
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposedHeaders: ['Authorization'],
  optionsSuccessStatus: 200
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions)); // Enable preflight for all routes

// Log CORS configuration for debugging
console.log(`🌐 CORS configured for origins: ${CORS_ORIGINS.join(', ')}`);

// --- END OF CORRECTED CODE BLOCK ---

// WebSocket configuration
const io = new Server(server, {
  cors: {
    origin: CORS_ORIGINS,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Store io instance in app for use in controllers
app.set('io', io);

// WebSocket authentication middleware
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');
    
    if (!token) {
      return next(new Error('Authentication token required'));
    }

    // Validate token (simplified version - you might want to use the full auth middleware)
    const jwt = require('jsonwebtoken');
    const jwtKeyManager = require('./utils/jwtKeys');
    
    const decoded = jwt.verify(token, jwtKeyManager.getPublicKey(), {
      algorithms: ['RS256'],
      issuer: 'sso-portal',
      audience: 'sso-apps'
    });

    const User = require('./models/User');
    const user = await User.findById(decoded.sub);
    
    if (!user || !user.isActive) {
      return next(new Error('User not found or inactive'));
    }

    socket.userId = user._id.toString();
    socket.user = {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role
    };

    next();
  } catch (error) {
    next(new Error('Authentication failed'));
  }
});

// WebSocket connection handling
io.on('connection', (socket) => {
  console.log(`🔌 User connected via WebSocket: ${socket.user.name} (${socket.user.email})`);
  
  // Join user-specific room
  socket.join(`user_${socket.userId}`);
  
  // Join admin room if user is admin
  if (socket.user.role === 'admin') {
    socket.join('admin');
  }

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log(`🔌 User disconnected: ${socket.user.name}`);
  });

  // Handle notification read events
  socket.on('notification_read', async (data) => {
    try {
      const Notification = require('./models/Notification');
      const notification = await Notification.findOne({ 
        _id: data.notificationId, 
        userId: socket.userId 
      });
      
      if (notification) {
        await notification.markAsRead();
        socket.emit('notification_updated', {
          id: notification._id,
          read: true
        });
      }
    } catch (error) {
      socket.emit('error', { message: 'Failed to mark notification as read' });
    }
  });
});

console.log('🔌 WebSocket server configured');

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// CSRF protection (skip for API routes that use JWT)
const csrfProtection = csurf({ 
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict'
  },
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS']
});

// Apply CSRF to non-API routes only
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return next();
  }
  return csrfProtection(req, res, next);
});

// Routes
console.log('🔗 Registering routes...');
app.use('/api/auth', authRoutes);
app.use('/api/apps', appsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/sso', ssoRoutes);
console.log('🔗 Registering auto-login routes...');
console.log('Auto-login routes object:', autoLoginRoutes);
app.use('/api/auto-login', autoLoginRoutes);

// Mount JWKS endpoint at root level for OAuth2/OpenID Connect compatibility
app.use('/', jwksRoutes);

console.log('✅ All routes registered successfully');

// Health check endpoint with detailed system information
app.get('/health', (req, res) => {
  const healthCheck = {
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    version: process.env.APP_VERSION || '2.0.0',
    memory: {
      used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + ' MB',
      total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024) + ' MB'
    },
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  };
  
  res.status(200).json(healthCheck);
});

// Favicon endpoint to prevent 404 errors
app.get('/favicon.ico', (req, res) => {
  res.status(204).end(); // No content
});

// Metrics endpoint for monitoring
app.get('/metrics', (req, res) => {
  if (process.env.ENABLE_METRICS !== 'true') {
    return res.status(404).json({ error: 'Metrics not enabled' });
  }
  
  const metrics = {
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    cpu: process.cpuUsage(),
    database: {
      readyState: mongoose.connection.readyState,
      host: mongoose.connection.host,
      port: mongoose.connection.port,
      name: mongoose.connection.name
    }
  };
  
  res.status(200).json(metrics);
});

// Enhanced global error handling middleware
app.use((err, req, res, next) => {
  const timestamp = new Date().toISOString();
  const errorId = Math.random().toString(36).substr(2, 9);
  
  // Log error details
  const errorLog = {
    timestamp,
    errorId,
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.id || 'anonymous'
  };
  
  console.error(`[${errorId}] ${err.message}`, err.stack);
  
  // Log to file in production
  if (process.env.NODE_ENV === 'production') {
    const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
    errorLogStream.write(`${JSON.stringify(errorLog)}\n`);
  }
  
  // Handle specific error types
  if (err.name === 'ValidationError') {
    return res.status(400).json({ 
      error: 'Validation Error',
      errorId,
      details: Object.values(err.errors).map(e => e.message)
    });
  }
  
  if (err.name === 'CastError') {
    return res.status(400).json({ 
      error: 'Invalid ID format',
      errorId
    });
  }
  
  if (err.name === 'MongoError' && err.code === 11000) {
    return res.status(400).json({ 
      error: 'Duplicate field value',
      errorId
    });
  }
  
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({ 
      error: 'Invalid token',
      errorId
    });
  }
  
  if (err.name === 'TokenExpiredError') {
    return res.status(401).json({ 
      error: 'Token expired',
      errorId
    });
  }
  
  // Default error response
  const statusCode = err.status || 500;
  const response = {
    error: statusCode >= 500 ? 'Internal Server Error' : err.message,
    errorId
  };
  
  // Include stack trace in development
  if (process.env.NODE_ENV === 'development') {
    response.stack = err.stack;
  }
  
  res.status(statusCode).json(response);
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// Enhanced Database Connection with retry logic
const connectDB = async () => {
  try {
    const options = {
      maxPoolSize: 10, // Maintain up to 10 socket connections
      serverSelectionTimeoutMS: 5000, // Keep trying to send operations for 5 seconds
      socketTimeoutMS: 45000, // Close sockets after 45 seconds of inactivity
      bufferCommands: false, // Disable mongoose buffering
    };
    
    // Use DB_URI if available, fallback to MONGO_URI
    const dbUri = process.env.DB_URI || process.env.MONGO_URI;
    
    // **ADDED CHECK**: Ensure dbUri is defined before connecting
    if (!dbUri) {
      console.error('❌ Database connection string not found in environment variables.');
      console.error('👉 Please create a .env file in the `backend` directory and define DB_URI or MONGO_URI.');
      console.error('   Example: MONGO_URI=mongodb://localhost:27017/sso-portal');
      process.exit(1); // Exit the application if the database URI is missing
    }

    await mongoose.connect(dbUri, options);
    console.log('✅ MongoDB connected successfully');
    
    // Log connection details
    console.log(`📊 Database: ${mongoose.connection.name}`);
    console.log(`🌐 Host: ${mongoose.connection.host}:${mongoose.connection.port}`);
    
  } catch (error) {
    console.error('❌ MongoDB connection error:', error);
    
    // Log to file in production
    if (process.env.NODE_ENV === 'production') {
      const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
      errorLogStream.write(`${new Date().toISOString()} - MongoDB connection failed: ${error.message}\n`);
    }
    
    // Retry connection after 5 seconds
    setTimeout(connectDB, 5000);
  }
};

// Handle connection events
mongoose.connection.on('disconnected', () => {
  console.warn('⚠️ MongoDB disconnected');
});

mongoose.connection.on('reconnected', () => {
  console.log('✅ MongoDB reconnected');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ MongoDB error:', err);
});

// Connect to database
connectDB();

// Enhanced graceful shutdown
const gracefulShutdown = (signal) => {
  console.log(`\n${signal} received, shutting down gracefully...`);
  
  // Stop accepting new connections
  server.close(() => {
    console.log('HTTP server closed');
    
    // Close database connection
    mongoose.connection.close(false).then(() => {
      console.log('MongoDB connection closed');
      
      // Close log streams
      if (process.env.NODE_ENV === 'production') {
        console.log('Closing log streams...');
      }
      
      console.log('Graceful shutdown completed');
      process.exit(0);
    }).catch((err) => {
      console.error('Error closing MongoDB connection:', err);
      process.exit(1);
    });
  });
  
  // Force close after 10 seconds
  setTimeout(() => {
    console.error('Could not close connections in time, forcefully shutting down');
    process.exit(1);
  }, 10000);
};

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  
  if (process.env.NODE_ENV === 'production') {
    const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
    errorLogStream.write(`${new Date().toISOString()} - Uncaught Exception: ${err.message}\n${err.stack}\n`);
  }
  
  gracefulShutdown('UNCAUGHT_EXCEPTION');
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  
  if (process.env.NODE_ENV === 'production') {
    const errorLogStream = fs.createWriteStream(path.join(logsDir, 'error.log'), { flags: 'a' });
    errorLogStream.write(`${new Date().toISOString()} - Unhandled Rejection: ${reason}\n`);
  }
  
  gracefulShutdown('UNHANDLED_REJECTION');
});

// Start server
const PORT = process.env.PORT || 5000;

// Force development mode if not explicitly set
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'development';
}
server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔗 Health check: http://localhost:${PORT}/health`);
  console.log(`📊 Metrics: http://localhost:${PORT}/metrics`);
  console.log(`📝 Logs directory: ${logsDir}`);
  console.log(`🔌 WebSocket server ready`);
});