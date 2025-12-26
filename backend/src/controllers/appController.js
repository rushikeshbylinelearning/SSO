const App = require('../models/App');
const AppCredential = require('../models/AppCredential');
const { validationResult } = require('express-validator');
const jwt = require('jsonwebtoken');
const jwtKeyManager = require('../utils/jwtKeys');
const SSOIntegrationGenerator = require('../services/ssoIntegrationGenerator');

// Helper function to generate SSO token for specific app
// Now includes app-specific credentials from AppCredential
// IMPORTANT: Always generates a fresh token with the current active key
const generateSSOToken = async (user, app) => {
  // Always get the current active key for signing (ensures fresh tokens use current key)
  const privateKey = jwtKeyManager.getPrivateKey();
  const keyId = jwtKeyManager.getKeyId();
  
  console.log(`[AppController] Generating new SSO token with current active key: ${keyId}`);
  console.log(`[AppController] This ensures every login gets a fresh token with the latest key`);
  
  // Retrieve app-specific credentials for this user
  let appEmail = null;
  let appPassword = null;
  let appCredId = null;
  let appCredentialAdditionalData = null;
  
  try {
    const mongoose = require('mongoose');
    const userId = user._id || user.id;
    const appId = app._id || app.id;
    
    // Ensure ObjectId format for query
    const userObjectId = mongoose.Types.ObjectId.isValid(userId) 
      ? (userId instanceof mongoose.Types.ObjectId ? userId : new mongoose.Types.ObjectId(userId))
      : userId;
    const appObjectId = mongoose.Types.ObjectId.isValid(appId)
      ? (appId instanceof mongoose.Types.ObjectId ? appId : new mongoose.Types.ObjectId(appId))
      : appId;
    
    console.log(`[AppController] Querying AppCredential for user: ${userObjectId}, app: ${appObjectId}`);
    
    const appCredential = await AppCredential.findOne({
      user: userObjectId,
      app: appObjectId,
      isActive: true
    });
    
    if (appCredential) {
      // Decrypt app-specific credentials
      try {
        appEmail = appCredential.getDecryptedUsername();
        appCredId = appCredential._id ? appCredential._id.toString() : null;
        appCredentialAdditionalData = appCredential.additionalData;
        console.log(`✅ [AppController] Retrieved app credential mapping for ${app.name}: appCredId=${appCredId}, appEmail=${appEmail}`);
        try {
          if (typeof appCredential.getDecryptedAdditionalData === 'function') {
            appCredentialAdditionalData = appCredential.getDecryptedAdditionalData();
            if (appCredentialAdditionalData) {
              console.log(`✅ [AppController] Credential additional data: ${JSON.stringify(appCredentialAdditionalData)}`);
            }
          }
        } catch (additionalDataError) {
          console.warn(`⚠️ [AppController] Failed to decrypt credential additional data: ${additionalDataError.message}`);
        }
      } catch (decryptError) {
        console.error(`❌ [AppController] Error decrypting credentials: ${decryptError.message}`);
        throw decryptError;
      }
    } else {
      console.warn(`⚠️ [AppController] No app credentials found for user ${user.email} (${userObjectId}) and app ${app.name} (${appObjectId})`);
      console.warn(`⚠️ [AppController] Query was: { user: ${userObjectId}, app: ${appObjectId}, isActive: true }`);
      console.warn(`⚠️ [AppController] Falling back to SSO email: ${user.email}`);
      // Fallback to SSO email if no credentials stored
      appEmail = user.email;
    }
  } catch (error) {
    console.error(`❌ [AppController] Error retrieving app credentials: ${error.message}`);
    console.error(`❌ [AppController] Error stack:`, error.stack);
    // Fallback to SSO email on error
    appEmail = user.email;
  }
  
  const mapRoleToCanonical = (role) => {
    if (!role) return 'employee';
    const normalized = role.toString().toLowerCase().trim();
    // Map common variations to canonical form
    if (normalized === 'admin' || normalized === 'administrator' || normalized === 'system') return 'admin';
    if (normalized === 'hr' || normalized === 'human resources') return 'hr';
    if (normalized === 'employee' || normalized === 'emp' || normalized === 'staff') return 'employee';
    if (normalized === 'intern' || normalized === 'internship') return 'intern';
    // Default to employee if unknown
    return normalized;
  };

  const extractRoleFromAdditionalData = (data) => {
    if (!data || typeof data !== 'object') {
      return null;
    }

    const preferredKeys = ['role', 'appRole', 'userRole', 'accountRole', 'accountType'];
    for (const key of preferredKeys) {
      const value = data[key];
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    }

    return null;
  };

  const additionalDataRole = extractRoleFromAdditionalData(appCredentialAdditionalData);
  const emailsDiffer = appEmail && user.email
    ? appEmail.toLowerCase() !== user.email.toLowerCase()
    : false;

  const ssoRole = mapRoleToCanonical(user.role);
  const canonicalEmployeeRole = mapRoleToCanonical('employee');
  const canonicalRole = additionalDataRole
    ? mapRoleToCanonical(additionalDataRole)
    : (emailsDiffer ? canonicalEmployeeRole : ssoRole || canonicalEmployeeRole);
  const roleSource = additionalDataRole
    ? 'app-credential'
    : (emailsDiffer ? 'credential-email-fallback' : 'sso-user');

  const payload = {
    sub: user._id ? user._id.toString() : user.id,
    iss: 'sso-portal',
    // Note: aud is set via audience option in jwt.sign() - don't set it here
    iat: Math.floor(Date.now() / 1000),
    // Note: exp is automatically calculated by jwt.sign() from expiresIn option
    
    // App-specific credentials (primary for auto-login)
    appEmail: appEmail,
    appName: app.name,
    
    // Required claims at top level for AMS compatibility (kept for backward compatibility)
    userId: user.id.toString(),
    email: appEmail || user.email,
    ssoEmail: user.email,
    name: user.name,
    role: canonicalRole,
    roles: [canonicalRole],
    appRole: canonicalRole,
    ssoRole,
    roleSource,
    authMethod: 'SSO',
    
    // Additional user info
    employeeId: user.employeeId || user.id.toString(),
    department: user.department,
    position: user.position,
    
    // Nested user object for backward compatibility
    user: {
      id: user.id.toString(),
      employeeId: user.employeeId || user.id.toString(),
      email: appEmail || user.email,
      ssoEmail: user.email,
      name: user.name,
      role: canonicalRole,
      ssoRole,
      roleSource,
      department: user.department,
      position: user.position
    },
    
    // App info
    app: {
      id: app._id.toString(),
      name: app.name,
      url: app.appUrl
    },
    appCredId: appCredId,
    appCredentialAdditionalData: appCredentialAdditionalData
  };

  // Sign token with explicit audience 'sso-apps'
  // IMPORTANT: Always use fixed 'sso-apps' audience, never use appId or dynamic values
  const token = jwt.sign(payload, privateKey, { 
    algorithm: 'RS256',
    audience: 'sso-apps', // Fixed value - do not use appId or appConfig.audience
    keyid: keyId,
    expiresIn: '15m' // 15 minutes - jwt.sign() will automatically calculate exp from this
  });
  
  // Decode token to verify audience and key ID were set correctly
  const decodedToken = jwt.decode(token, { complete: true });
  const tokenKeyId = decodedToken ? decodedToken.header.kid : null;
  const currentActiveKeyId = jwtKeyManager.getKeyId();
  
  console.log(`✅ [AppController] Fresh SSO token generated successfully for ${user.email}`);
  console.log(`✅ [AppController] Token signed with key: ${tokenKeyId || keyId} (current active: ${currentActiveKeyId})`);
  console.log(`✅ [AppController] Token audience: ${decodedToken?.payload?.aud || decodedToken?.aud}`);
  console.log(`✅ [AppController] Token expires in 15 minutes (fresh token for every login)`);
  
  if (tokenKeyId !== currentActiveKeyId && keyId !== currentActiveKeyId) {
    console.warn(`⚠️ [AppController] WARNING: Token key ID doesn't match current active key!`);
  } else {
    console.log(`✅ [AppController] Token uses current active key - will be valid for validation`);
  }
  
  if (payload.appEmail) {
    console.log(`✅ Token includes app credentials for: ${payload.appEmail}`);
  }
  console.log(`[AppController] Credential email match: ${!emailsDiffer}, resolvedRole=${canonicalRole}, ssoRole=${ssoRole}, source=${roleSource}`);
  if (additionalDataRole) {
    console.log(`[AppController] Role supplied via credential additional data: ${additionalDataRole}`);
  }
  return token;
};

// GET /api/apps - Get apps for the current user (role-filtered)
exports.getApps = async (req, res) => {
  try {
    const apps = await App.findByRole(req.user.role);
    
    // Generate SSO URLs for each app
    const appsWithSSO = await Promise.all(apps.map(async (app) => {
      const appData = app.toObject();
      
      if (app.ssoEnabled) {
        // Generate SSO token for this specific app (now async)
        const ssoToken = await generateSSOToken(req.user, app);
        
        // Create SSO URL - for AMS, redirect to /login endpoint with token parameter
        let ssoUrl;
        if (app.name.toLowerCase().includes('ams') || app.name.toLowerCase().includes('attendance')) {
          // AMS-specific redirect to /login endpoint (LoginPage handles SSO tokens)
          // Ensure appUrl points to AMS frontend (port 5173)
          const amsFrontendUrl = process.env.AMS_FRONTEND_URL || 'http://localhost:5173';
          const amsBaseUrl = (app.appUrl && app.appUrl.includes('localhost:5173')) 
            ? app.appUrl.replace(/\/$/, '')
            : amsFrontendUrl;
          // Use sso_token parameter name that LoginPage expects
          ssoUrl = `${amsBaseUrl}/login?sso_token=${ssoToken}`;
          console.log(`[AppController] Generated AMS SSO URL: ${ssoUrl}`);
        } else {
          // Generic app redirect using callback URL
          const baseUrl = app.ssoCallbackUrl || app.appUrl;
          ssoUrl = new URL(baseUrl);
          ssoUrl.searchParams.set('sso_token', ssoToken);
          ssoUrl.searchParams.set('return_url', app.ssoRedirectUrl || app.appUrl);
          ssoUrl = ssoUrl.toString();
        }
        
        appData.ssoUrl = ssoUrl;
        appData.ssoEnabled = true;
      } else {
        appData.ssoUrl = app.appUrl;
        appData.ssoEnabled = false;
      }
      
      return appData;
    }));
    
    res.json(appsWithSSO);
  } catch (error) {
    console.error('Error fetching apps:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/apps/all - Get all apps (Admin only, with pagination and search)
exports.getAllApps = async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 10, 
      search = '', 
      category = '', 
      isActive = '' 
    } = req.query;

    // Build filter object
    const filter = {};
    
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (category) {
      filter.category = category;
    }
    
    if (isActive !== '') {
      filter.isActive = isActive === 'true';
    }

    // Calculate skip for pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const sort = { sortOrder: 1, name: 1 };

    // Get apps with pagination
    const apps = await App.find(filter)
      .populate('createdBy', 'name email')
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit));

    // Get total count for pagination
    const totalApps = await App.countDocuments(filter);
    const totalPages = Math.ceil(totalApps / parseInt(limit));
    
    res.json({
      apps,
      pagination: {
        currentPage: parseInt(page),
        totalPages,
        totalApps,
        hasNextPage: parseInt(page) < totalPages,
        hasPrevPage: parseInt(page) > 1
      }
    });
  } catch (error) {
    console.error('Error fetching all apps:', error);
    console.error('Error details:', error.message, error.stack);
    res.status(500).json({ 
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
};

// GET /api/apps/categories - Get app categories
exports.getCategories = async (req, res) => {
  try {
    const categories = await App.distinct('category');
    res.json(categories);
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/apps/:id - Get single app
exports.getApp = async (req, res) => {
  try {
    const app = await App.findById(req.params.id).populate('createdBy', 'name email');
    
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    // Check if user has access to this app
    if (!app.rolesAllowed.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json(app);
  } catch (error) {
    console.error('Error fetching app:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/apps - Create new app (Admin only)
exports.createApp = async (req, res) => {
  try {
    console.log('📥 Received app creation request:', req.body);
    
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.log('❌ Validation errors:', errors.array());
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const { name, description, iconUrl, appUrl, ssoCallbackUrl, rolesAllowed, category, sortOrder, metadata, autoGenerateIntegration } = req.body;

    // Normalize URLs - add https:// if not present
    const normalizeUrl = (url) => {
      if (!url) return url;
      if (url.startsWith('http://') || url.startsWith('https://')) {
        return url;
      }
      return `https://${url}`;
    };

    const normalizedAppUrl = normalizeUrl(appUrl);
    const normalizedIconUrl = iconUrl ? normalizeUrl(iconUrl) : iconUrl;
    
    // Auto-generate ssoCallbackUrl if not provided
    let normalizedSsoCallbackUrl = ssoCallbackUrl ? normalizeUrl(ssoCallbackUrl) : null;
    if (!normalizedSsoCallbackUrl) {
      // Remove trailing slash and add /auth/callback
      const baseUrl = normalizedAppUrl.replace(/\/$/, '');
      normalizedSsoCallbackUrl = `${baseUrl}/auth/callback`;
    }

    console.log('✅ Validation passed, creating app with data:', {
      name, description, iconUrl: normalizedIconUrl, appUrl: normalizedAppUrl, ssoCallbackUrl: normalizedSsoCallbackUrl, rolesAllowed, category, sortOrder, metadata, autoGenerateIntegration
    });

    const app = new App({
      name,
      description,
      iconUrl: normalizedIconUrl,
      appUrl: normalizedAppUrl,
      ssoCallbackUrl: normalizedSsoCallbackUrl,
      rolesAllowed,
      category,
      sortOrder: sortOrder || 0,
      metadata: metadata || {},
      createdBy: req.user.id
    });

    console.log('💾 Saving app to database...');
    const createdApp = await app.save();
    await createdApp.populate('createdBy', 'name email');
    
    console.log('✅ App created successfully:', createdApp._id);

    // Auto-generate SSO integration files if requested
    if (autoGenerateIntegration !== false) {
      try {
        console.log('🔧 Auto-generating SSO integration files...');
        const integrationGenerator = new SSOIntegrationGenerator({
          ssoPortalUrl: process.env.SSO_PORTAL_URL || (process.env.NODE_ENV === 'production' ? 'https://sso.bylinelms.com' : 'http://localhost:5000')
        });
        
        const integrationResult = await integrationGenerator.generateIntegrationFiles(createdApp);
        
        // Update app with integration info
        createdApp.integrationGenerated = true;
        createdApp.integrationPath = integrationResult.appDir;
        createdApp.clientId = integrationResult.config.sso.clientId;
        createdApp.clientSecret = integrationResult.config.sso.clientSecret;
        await createdApp.save();

        console.log('🎉 SSO integration files generated successfully');
        
        // Add integration info to response
        createdApp.integrationInfo = {
          generated: true,
          path: integrationResult.appDir,
          files: integrationResult.files,
          clientId: integrationResult.config.sso.clientId
        };
      } catch (integrationError) {
        console.error('⚠️ Error generating integration files:', integrationError);
        // Don't fail the app creation, just log the error
        createdApp.integrationError = integrationError.message;
      }
    }
    
    res.status(201).json(createdApp);
  } catch (error) {
    console.error('Error creating app:', error);
    console.error('Error details:', error.message, error.stack);
    res.status(500).json({ 
      message: 'Server error',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
};

// PUT /api/apps/:id - Update app (Admin only)
exports.updateApp = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        message: 'Validation failed', 
        errors: errors.array() 
      });
    }

    const app = await App.findById(req.params.id);
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    const { 
      name, 
      description, 
      iconUrl, 
      appUrl, 
      ssoCallbackUrl,
      rolesAllowed, 
      category, 
      sortOrder, 
      isActive, 
      metadata 
    } = req.body;

    // Normalize URLs helper
    const normalizeUrl = (url) => {
      if (!url) return url;
      if (url.startsWith('http://') || url.startsWith('https://')) {
        return url;
      }
      return `https://${url}`;
    };

    // Update fields if provided
    if (name !== undefined) app.name = name;
    if (description !== undefined) app.description = description;
    if (iconUrl !== undefined) app.iconUrl = iconUrl ? normalizeUrl(iconUrl) : iconUrl;
    if (appUrl !== undefined) {
      app.appUrl = normalizeUrl(appUrl);
      // If appUrl changed and ssoCallbackUrl is not explicitly set, auto-generate it
      if (ssoCallbackUrl === undefined && !app.ssoCallbackUrl) {
        const baseUrl = app.appUrl.replace(/\/$/, '');
        app.ssoCallbackUrl = `${baseUrl}/auth/callback`;
      }
    }
    if (ssoCallbackUrl !== undefined) {
      app.ssoCallbackUrl = ssoCallbackUrl ? normalizeUrl(ssoCallbackUrl) : ssoCallbackUrl;
    }
    if (rolesAllowed !== undefined) app.rolesAllowed = rolesAllowed;
    if (category !== undefined) app.category = category;
    if (sortOrder !== undefined) app.sortOrder = sortOrder;
    if (isActive !== undefined) app.isActive = isActive;
    if (metadata !== undefined) app.metadata = metadata;

    const updatedApp = await app.save();
    await updatedApp.populate('createdBy', 'name email');
    
    res.json(updatedApp);
  } catch (error) {
    console.error('Error updating app:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// DELETE /api/apps/:id - Delete app (Admin only)
exports.deleteApp = async (req, res) => {
  try {
    const app = await App.findById(req.params.id);
    
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    await App.findByIdAndDelete(req.params.id);
    res.json({ message: 'App deleted successfully' });
  } catch (error) {
    console.error('Error deleting app:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/apps/:id/toggle - Toggle app active status (Admin only)
exports.toggleAppStatus = async (req, res) => {
  try {
    const app = await App.findById(req.params.id);
    
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    app.isActive = !app.isActive;
    await app.save();
    
    res.json({ 
      message: `App ${app.isActive ? 'activated' : 'deactivated'} successfully`,
      app 
    });
  } catch (error) {
    console.error('Error toggling app status:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/apps/:id/generate-sso-token - Generate SSO token for specific app
exports.generateSSOToken = async (req, res) => {
  try {
    const appId = req.params.id;
    const user = req.user;
    
    console.log(`🔐 [SSO-Token-Gen] Generating SSO token for app ${appId} by user ${user.email}`);
    console.log(`🔐 [SSO-Token-Gen] User details:`, {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name
    });
    
    // Find the app
    const app = await App.findById(appId);
    if (!app) {
      console.log(`❌ [SSO-Token-Gen] App not found: ${appId}`);
      return res.status(404).json({
        success: false,
        message: 'Application not found',
        error: 'APP_NOT_FOUND'
      });
    }
    
    console.log(`📱 [SSO-Token-Gen] App found:`, {
      id: app._id,
      name: app.name,
      url: app.appUrl,
      isActive: app.isActive,
      rolesAllowed: app.rolesAllowed
    });
    
    if (!app.isActive) {
      console.log(`❌ [SSO-Token-Gen] App is inactive: ${app.name}`);
      return res.status(400).json({
        success: false,
        message: 'Application is not active',
        error: 'APP_INACTIVE'
      });
    }
    
    // Check if user has access to this app
    if (!app.rolesAllowed.includes(user.role)) {
      console.log(`❌ [SSO-Token-Gen] Access denied for user ${user.email} (role: ${user.role}) to app ${app.name}`);
      return res.status(403).json({
        success: false,
        message: 'Access denied to this application',
        error: 'ACCESS_DENIED'
      });
    }
    
    // Generate SSO token for this specific app
    console.log(`🔑 [SSO-Token-Gen] Generating token with payload:`, {
      sub: user.id.toString(),
      email: user.email,
      role: user.role,
      appId: app._id.toString(),
      appName: app.name
    });
    
    const ssoToken = await generateSSOToken(user, app);
    
    console.log(`✅ [SSO-Token-Gen] SSO token generated successfully for ${app.name}`);
    console.log(`🔑 [SSO-Token-Gen] Token preview: ${ssoToken.substring(0, 50)}...`);
    
    res.json({
      success: true,
      message: 'SSO token generated successfully',
      token: ssoToken,
      app: {
        id: app._id,
        name: app.name,
        url: app.appUrl
      },
      expiresIn: '15m'
    });
    
  } catch (error) {
    console.error('❌ [SSO-Token-Gen] Error generating SSO token:', error);
    console.error('❌ [SSO-Token-Gen] Error stack:', error.stack);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

// GET /api/apps/:id/sso-url - Generate SSO URL for specific app
exports.generateSSOUrl = async (req, res) => {
  try {
    const app = await App.findById(req.params.id);
    
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    // Check if user has access to this app
    if (!app.rolesAllowed.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    if (!app.ssoEnabled) {
      return res.json({
        ssoUrl: app.appUrl,
        message: 'SSO is disabled for this app'
      });
    }

    // Generate SSO token (now async)
    const ssoToken = await generateSSOToken(req.user, app);
    
    // Create SSO URL using callback URL if available, otherwise use app URL
    const baseUrl = app.ssoCallbackUrl || app.appUrl;
    const ssoUrl = new URL(baseUrl);
    ssoUrl.searchParams.set('sso_token', ssoToken);
    ssoUrl.searchParams.set('return_url', app.ssoRedirectUrl || app.appUrl);
    
    res.json({
      ssoUrl: ssoUrl.toString(),
      app: {
        id: app._id,
        name: app.name,
        url: app.appUrl
      },
      expiresIn: 15 * 60 // 15 minutes in seconds
    });
  } catch (error) {
    console.error('Error generating SSO URL:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/apps/:id/generate-integration - Generate SSO integration files for existing app
exports.generateIntegration = async (req, res) => {
  try {
    const app = await App.findById(req.params.id);
    
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    console.log(`🔧 Generating SSO integration for app: ${app.name}`);
    
    const integrationGenerator = new SSOIntegrationGenerator({
      ssoPortalUrl: process.env.SSO_PORTAL_URL || (process.env.NODE_ENV === 'production' ? 'https://sso.bylinelms.com' : 'http://localhost:5000')
    });
    
    const integrationResult = await integrationGenerator.generateIntegrationFiles(app);
    
    // Update app with integration info
    app.integrationGenerated = true;
    app.integrationPath = integrationResult.appDir;
    app.clientId = integrationResult.config.sso.clientId;
    app.clientSecret = integrationResult.config.sso.clientSecret;
    await app.save();

    console.log('🎉 SSO integration files generated successfully');
    
    res.json({
      message: 'SSO integration files generated successfully',
      app: {
        id: app._id,
        name: app.name
      },
      integration: {
        path: integrationResult.appDir,
        files: integrationResult.files,
        clientId: integrationResult.config.sso.clientId,
        config: integrationResult.config
      }
    });
  } catch (error) {
    console.error('Error generating integration:', error);
    res.status(500).json({ 
      message: 'Error generating SSO integration files',
      error: error.message 
    });
  }
};

// GET /api/apps/:id/integration-status - Get integration status for an app
exports.getIntegrationStatus = async (req, res) => {
  try {
    const app = await App.findById(req.params.id);
    
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    const status = {
      app: {
        id: app._id,
        name: app.name,
        url: app.appUrl
      },
      integration: {
        generated: app.integrationGenerated || false,
        path: app.integrationPath || null,
        clientId: app.clientId || null,
        hasClientSecret: !!app.clientSecret,
        error: app.integrationError || null
      },
      sso: {
        enabled: app.ssoEnabled,
        callbackUrl: app.ssoCallbackUrl,
        redirectUrl: app.ssoRedirectUrl,
        logoutUrl: app.ssoLogoutUrl
      }
    };

    res.json(status);
  } catch (error) {
    console.error('Error getting integration status:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// DELETE /api/apps/:id/integration - Clean up integration files
exports.cleanupIntegration = async (req, res) => {
  try {
    const app = await App.findById(req.params.id);
    
    if (!app) {
      return res.status(404).json({ message: 'App not found' });
    }

    if (!app.integrationGenerated) {
      return res.status(400).json({ message: 'No integration files to clean up' });
    }

    console.log(`🗑️ Cleaning up integration files for app: ${app.name}`);
    
    const integrationGenerator = new SSOIntegrationGenerator();
    await integrationGenerator.cleanupIntegrationFiles(app._id.toString());
    
    // Update app
    app.integrationGenerated = false;
    app.integrationPath = null;
    app.clientId = null;
    app.clientSecret = null;
    app.integrationError = null;
    await app.save();

    res.json({
      message: 'Integration files cleaned up successfully',
      app: {
        id: app._id,
        name: app.name
      }
    });
  } catch (error) {
    console.error('Error cleaning up integration:', error);
    res.status(500).json({ 
      message: 'Error cleaning up integration files',
      error: error.message 
    });
  }
};