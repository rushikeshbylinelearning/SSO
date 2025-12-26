const axios = require('axios');
const jwt = require('jsonwebtoken');
const App = require('../models/App');
const AppCredential = require('../models/AppCredential');
const encryptionService = require('../utils/encryption');
const jwtKeyManager = require('../utils/jwtKeys');

/**
 * Backend Auto-Login Controller
 * Performs automatic login to target applications without showing login pages
 */
class AutoLoginController {
  
  /**
   * Get credentials for an app (without launching)
   * POST /api/auto-login
   */
  async getCredentials(req, res) {
    try {
      const { appId } = req.body;
      const userId = req.user.id;
      
      if (!appId) {
        return res.status(400).json({
          success: false,
          message: 'appId is required',
          error: 'MISSING_APP_ID'
        });
      }
      
      console.log(`🔐 Fetching credentials for app ${appId} by user ${userId}`);
      
      // Get app details
      const app = await App.findById(appId);
      if (!app) {
        return res.status(404).json({
          success: false,
          message: 'Application not found',
          error: 'APP_NOT_FOUND'
        });
      }
      
      if (!app.isActive) {
        return res.status(400).json({
          success: false,
          message: 'Application is not active',
          error: 'APP_INACTIVE'
        });
      }
      
      // Get user credentials for this app
      const credential = await AppCredential.findOne({
        user: userId,
        app: app._id,
        isActive: true
      });
      
      if (!credential) {
        return res.status(404).json({
          success: false,
          message: 'No credentials found for this application',
          error: 'NO_CREDENTIALS'
        });
      }
      
      // Decrypt credentials
      const username = credential.username;
      const password = encryptionService.decrypt(credential.encryptedPassword);
      
      console.log(`✅ Credentials retrieved for ${app.name}`);
      
      return res.json({
        success: true,
        credentials: {
          username: username,
          password: password
        },
        appName: app.name
      });
      
    } catch (error) {
      console.error('❌ Get credentials error:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Internal server error while fetching credentials',
        error: error.message
      });
    }
  }
  
  /**
   * Launch application with backend auto-login
   * POST /api/auto-login/launch/:appId
   */
  async launchApp(req, res) {
    try {
      const { appId } = req.params;
      const userId = req.user.id;
      
      console.log(`🚀 Backend auto-login request for app ${appId} by user ${userId}`);
      
      // Get app details
      const app = await App.findById(appId);
      if (!app) {
        return res.status(404).json({
          success: false,
          message: 'Application not found',
          error: 'APP_NOT_FOUND'
        });
      }
      
      if (!app.isActive) {
        return res.status(400).json({
          success: false,
          message: 'Application is not active',
          error: 'APP_INACTIVE'
        });
      }
      
      console.log(`🎯 Processing launch for app: ${app.name} (${app.appUrl})`);
      
      // Check if this is AMS (Attendance Management System)
      const isAMS = app.name.toLowerCase().includes('attendance') || 
                    app.name.toLowerCase().includes('ams') ||
                    app.appUrl.includes('localhost:5173') ||
                    app.appUrl.includes('localhost:3001');
      
      if (isAMS) {
        console.log(`🔐 Detected AMS app, generating SSO token...`);
        return await this.handleAMSLaunch(req, res, app);
      }
      
      // For other apps, use traditional credential-based auto-login
      return await this.handleTraditionalLaunch(req, res, app);
      
    } catch (error) {
      console.error('❌ Auto-login controller error:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Internal server error during auto-login',
        error: error.message
      });
    }
  }
  
  /**
   * Handle AMS launch with SSO token
   * Now includes app-specific credentials from AppCredential
   */
  async handleAMSLaunch(req, res, app) {
    try {
      const user = req.user;
      
      console.log(`🔐 Generating SSO token for AMS for user: ${user.email}`);
      
      // Generate SSO token for AMS (now includes app credentials)
      const ssoToken = await this.generateSSOToken(user, app);
      
      // Determine AMS frontend URL
      const amsFrontendUrl = process.env.AMS_FRONTEND_URL || 'http://localhost:5173';
      const redirectUrl = `${amsFrontendUrl}/sso-login?token=${ssoToken}&redirect=${encodeURIComponent('/dashboard')}`;
      
      console.log(`✅ SSO token generated, redirecting to: ${redirectUrl}`);
      
      return res.json({
        success: true,
        message: 'SSO token generated successfully',
        redirectUrl: redirectUrl,
        method: 'sso-token',
        appName: app.name,
        token: ssoToken // Include token for debugging
      });
      
    } catch (error) {
      console.error('❌ AMS SSO launch error:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Failed to generate SSO token for AMS',
        error: error.message
      });
    }
  }
  
  /**
   * Handle traditional app launch with credentials
   */
  async handleTraditionalLaunch(req, res, app) {
    try {
      const userId = req.user.id;
      
      // Get user credentials for this app
      const credential = await AppCredential.findOne({
        user: userId,
        app: app._id,
        isActive: true
      });
      
      if (!credential) {
        return res.status(400).json({
          success: false,
          message: 'No credentials found for this application',
          error: 'NO_CREDENTIALS'
        });
      }
      
      console.log(`🔐 Found credentials for ${app.name}, performing backend login...`);
      
      // Perform backend auto-login
      const loginResult = await this.performBackendLogin(app, credential);
      
      if (loginResult.success) {
        console.log(`✅ Backend auto-login successful for ${app.name}`);
        
        // Return the authenticated URL for redirect
        return res.json({
          success: true,
          message: 'Backend auto-login successful',
          redirectUrl: loginResult.redirectUrl,
          method: 'backend-auto-login',
          appName: app.name
        });
      } else {
        console.log(`⚠️ Backend auto-login failed for ${app.name}: ${loginResult.error}`);
        console.log(`📋 Falling back to credential-passing method for ${app.name}`);
        
        // Decrypt credentials for credential-passing fallback
        const username = credential.username;
        const password = encryptionService.decrypt(credential.encryptedPassword);
        
        // Return success with credential-passing method
        return res.json({
          success: true,
          message: 'Backend auto-login not available, using credential-passing',
          redirectUrl: app.appUrl,
          method: 'credential-passing',
          credentials: {
            username: username,
            password: password
          },
          fallbackUrl: app.appUrl,
          appName: app.name
        });
      }
      
    } catch (error) {
      console.error('❌ Traditional launch error:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Internal server error during traditional auto-login',
        error: error.message
      });
    }
  }
  
  /**
   * Generate SSO token for AMS
   * Now includes app-specific credentials from AppCredential
   */
  async generateSSOToken(user, app) {
    const privateKey = jwtKeyManager.getPrivateKey();
    const keyId = jwtKeyManager.getKeyId();
    
    // Retrieve app-specific credentials for this user
    let appEmail = null;
    let appPassword = null;
    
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
      
      console.log(`[AutoLoginController] Querying AppCredential for user: ${userObjectId}, app: ${appObjectId}`);
      
      const appCredential = await AppCredential.findOne({
        user: userObjectId,
        app: appObjectId,
        isActive: true
      });
      
      if (appCredential) {
        // Decrypt app-specific credentials
        try {
          appEmail = appCredential.getDecryptedUsername();
          appPassword = appCredential.getDecryptedPassword();
          console.log(`✅ [AutoLoginController] Retrieved app credentials for ${app.name}: ${appEmail}`);
          console.log(`✅ [AutoLoginController] Password retrieved: ${appPassword ? 'YES' : 'NO'}`);
        } catch (decryptError) {
          console.error(`❌ [AutoLoginController] Error decrypting credentials: ${decryptError.message}`);
          throw decryptError;
        }
      } else {
        console.warn(`⚠️ [AutoLoginController] No app credentials found for user ${user.email} (${userObjectId}) and app ${app.name} (${appObjectId})`);
        console.warn(`⚠️ [AutoLoginController] Query was: { user: ${userObjectId}, app: ${appObjectId}, isActive: true }`);
        console.warn(`⚠️ [AutoLoginController] Falling back to SSO email: ${user.email}`);
        // Fallback to SSO email if no credentials stored
        appEmail = user.email;
        appPassword = null; // No password available
      }
    } catch (error) {
      console.error(`❌ [AutoLoginController] Error retrieving app credentials: ${error.message}`);
      console.error(`❌ [AutoLoginController] Error stack:`, error.stack);
      // Fallback to SSO email on error
      appEmail = user.email;
      appPassword = null;
    }
    
    const payload = {
      sub: user.id.toString(),
      iss: 'sso-portal',
      // Note: aud is set via audience option in jwt.sign() - don't set it here
      iat: Math.floor(Date.now() / 1000),
      // Note: exp is automatically calculated by jwt.sign() from expiresIn option
      
      // App-specific credentials (primary for auto-login)
      appEmail: appEmail,
      appPassword: appPassword,
      appName: app.name,
      
      // SSO user info (kept for reference/backward compatibility)
      employeeId: user.employeeId || user.id.toString(),
      email: user.email, // SSO email
      user: {
        id: user.id.toString(),
        employeeId: user.employeeId || user.id.toString(),
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department,
        position: user.position
      },
      app: {
        id: app._id.toString(),
        name: app.name,
        url: app.appUrl
      }
    };

    // Sign token with explicit audience 'sso-apps'
    // IMPORTANT: Always use fixed 'sso-apps' audience, never use appId or dynamic values
    const token = jwt.sign(payload, privateKey, { 
      algorithm: 'RS256',
      audience: 'sso-apps', // Fixed value - do not use appId or appConfig.audience
      keyid: keyId,
      expiresIn: '15m' // 15 minutes - jwt.sign() will automatically calculate exp from this
    });
    
    // Decode token to verify audience was set correctly
    const decodedToken = jwt.decode(token);
    console.log(`✅ SSO access token generated successfully for ${user.email}`);
    console.log(`✅ SSO launch token created with audience: ${decodedToken.aud}`);
    return token;
  }
  
  /**
   * Perform backend login to target application
   */
  async performBackendLogin(app, credential) {
    try {
      console.log(`🔐 Attempting backend login for ${app.name}...`);
      console.log(`🌐 Target URL: ${app.appUrl}`);
      
      // Decrypt credentials
      const username = credential.username;
      const password = encryptionService.decrypt(credential.encryptedPassword);
      
      // Create axios instance with proper configuration
      const axiosInstance = axios.create({
        timeout: 30000,
        maxRedirects: 5,
        validateStatus: (status) => status < 500, // Accept redirects and client errors
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        }
      });
      
      // Step 1: Get the login page to extract form data
      console.log(`📄 Fetching login page from ${app.appUrl}...`);
      const loginPageResponse = await axiosInstance.get(app.appUrl);
      const loginPageHtml = loginPageResponse.data;
      
      // Step 2: Extract login form data
      const formData = this.extractLoginForm(loginPageHtml, app.appUrl);
      
      if (!formData) {
        console.log('⚠️ Could not extract login form, trying direct login...');
        return await this.tryDirectLogin(app, username, password, axiosInstance);
      }
      
      console.log(`📝 Found login form: ${formData.action}`);
      console.log(`🔍 Form fields:`, Object.keys(formData.fields));
      
      // Step 3: Perform login POST request
      console.log(`🔐 Submitting login form...`);
      const loginResponse = await axiosInstance.post(formData.action, formData.fields, {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': app.appUrl,
          'Origin': new URL(app.appUrl).origin
        }
      });
      
      console.log(`📊 Login response status: ${loginResponse.status}`);
      
      // Step 4: Check if login was successful
      if (this.isLoginSuccessful(loginResponse, app.appUrl)) {
        console.log(`✅ Login successful for ${app.name}`);
        
        // Extract session cookies
        const cookies = this.extractCookies(loginResponse);
        console.log(`🍪 Extracted ${cookies.length} cookies`);
        
        // Find dashboard URL
        const dashboardUrl = this.findDashboardUrl(loginResponse, app.appUrl);
        console.log(`🏠 Dashboard URL: ${dashboardUrl}`);
        
        return {
          success: true,
          redirectUrl: dashboardUrl,
          cookies: cookies,
          sessionData: {
            cookies: cookies,
            userAgent: axiosInstance.defaults.headers['User-Agent']
          }
        };
      } else {
        console.log(`❌ Login failed for ${app.name}`);
        return {
          success: false,
          error: 'Login failed - invalid credentials or form detection failed'
        };
      }
      
    } catch (error) {
      console.error(`❌ Backend login error for ${app.name}:`, error.message);
      return {
        success: false,
        error: `Backend login failed: ${error.message}`
      };
    }
  }
  
  /**
   * Extract login form from HTML
   */
  extractLoginForm(html, baseUrl) {
    try {
      // Common login form patterns
      const patterns = [
        /<form[^>]*action=["']([^"']*)["'][^>]*>[\s\S]*?<\/form>/gi,
        /<form[^>]*>[\s\S]*?action=["']([^"']*)["'][\s\S]*?<\/form>/gi
      ];
      
      for (const pattern of patterns) {
        const matches = html.match(pattern);
        if (matches) {
          for (const match of matches) {
            const form = this.parseForm(match, baseUrl);
            if (form && this.isLoginForm(form)) {
              return form;
            }
          }
        }
      }
      
      return null;
    } catch (error) {
      console.error('Form extraction error:', error.message);
      return null;
    }
  }
  
  /**
   * Parse form HTML and extract fields
   */
  parseForm(formHtml, baseUrl) {
    try {
      // Extract action URL
      const actionMatch = formHtml.match(/action=["']([^"']*)["']/i);
      const action = actionMatch ? actionMatch[1] : '';
      const fullActionUrl = action.startsWith('http') ? action : new URL(action, baseUrl).toString();
      
      // Extract input fields
      const inputMatches = formHtml.match(/<input[^>]*>/gi) || [];
      const fields = {};
      
      for (const input of inputMatches) {
        const nameMatch = input.match(/name=["']([^"']*)["']/i);
        const valueMatch = input.match(/value=["']([^"']*)["']/i);
        const typeMatch = input.match(/type=["']([^"']*)["']/i);
        
        if (nameMatch) {
          const name = nameMatch[1];
          const value = valueMatch ? valueMatch[1] : '';
          const type = typeMatch ? typeMatch[1].toLowerCase() : 'text';
          
          // Skip hidden fields that might be CSRF tokens
          if (type === 'hidden' && (name.includes('token') || name.includes('csrf'))) {
            fields[name] = value;
          } else if (type === 'text' || type === 'email') {
            // This might be username field
            fields[name] = ''; // Will be filled with actual credentials
          } else if (type === 'password') {
            // This is password field
            fields[name] = ''; // Will be filled with actual credentials
          }
        }
      }
      
      return {
        action: fullActionUrl,
        fields: fields
      };
    } catch (error) {
      console.error('Form parsing error:', error.message);
      return null;
    }
  }
  
  /**
   * Check if this looks like a login form
   */
  isLoginForm(form) {
    const fields = Object.keys(form.fields);
    const hasPassword = fields.some(field => 
      field.toLowerCase().includes('password') || 
      field.toLowerCase().includes('pass')
    );
    const hasUsername = fields.some(field => 
      field.toLowerCase().includes('username') || 
      field.toLowerCase().includes('email') || 
      field.toLowerCase().includes('user') ||
      field.toLowerCase().includes('login')
    );
    
    return hasPassword && hasUsername;
  }
  
  /**
   * Try direct login without form extraction
   */
  async tryDirectLogin(app, username, password, axiosInstance) {
    try {
      console.log(`🔄 Trying direct login for ${app.name}...`);
      
      // Common login endpoints to try
      const loginEndpoints = [
        '/login',
        '/auth/login',
        '/signin',
        '/user/login',
        '/api/login',
        '/api/auth/login'
      ];
      
      const baseUrl = new URL(app.appUrl);
      
      for (const endpoint of loginEndpoints) {
        try {
          const loginUrl = `${baseUrl.origin}${endpoint}`;
          console.log(`🔍 Trying login endpoint: ${loginUrl}`);
          
          const response = await axiosInstance.post(loginUrl, {
            username: username,
            password: password,
            email: username,
            user: username,
            login: username
          }, {
            headers: {
              'Content-Type': 'application/json'
            }
          });
          
          if (response.status === 200 || response.status === 302) {
            console.log(`✅ Direct login successful via ${loginUrl}`);
            return {
              success: true,
              redirectUrl: app.appUrl,
              method: 'direct-login'
            };
          }
        } catch (error) {
          // Continue to next endpoint
          continue;
        }
      }
      
      return {
        success: false,
        error: 'Direct login failed - no working endpoints found'
      };
    } catch (error) {
      return {
        success: false,
        error: `Direct login error: ${error.message}`
      };
    }
  }
  
  /**
   * Check if login was successful
   */
  isLoginSuccessful(response, originalUrl) {
    // Check for redirect to dashboard
    if (response.status === 302 || response.status === 301) {
      const location = response.headers.location;
      if (location && !location.includes('login') && !location.includes('signin')) {
        return true;
      }
    }
    
    // Check response content for success indicators
    const content = response.data || '';
    const successIndicators = [
      'dashboard',
      'welcome',
      'logout',
      'profile',
      'home',
      'main'
    ];
    
    const failureIndicators = [
      'login',
      'signin',
      'error',
      'invalid',
      'incorrect',
      'failed'
    ];
    
    const hasSuccess = successIndicators.some(indicator => 
      content.toLowerCase().includes(indicator)
    );
    
    const hasFailure = failureIndicators.some(indicator => 
      content.toLowerCase().includes(indicator)
    );
    
    return hasSuccess && !hasFailure;
  }
  
  /**
   * Extract cookies from response
   */
  extractCookies(response) {
    const cookies = [];
    const setCookieHeaders = response.headers['set-cookie'] || [];
    
    for (const cookieHeader of setCookieHeaders) {
      const cookie = cookieHeader.split(';')[0];
      if (cookie) {
        cookies.push(cookie);
      }
    }
    
    return cookies;
  }
  
  /**
   * Find dashboard URL from response
   */
  findDashboardUrl(response, originalUrl) {
    // Check for redirect location
    if (response.headers.location) {
      return response.headers.location;
    }
    
    // Look for dashboard links in content
    const content = response.data || '';
    const dashboardPatterns = [
      /href=["']([^"']*dashboard[^"']*)["']/i,
      /href=["']([^"']*home[^"']*)["']/i,
      /href=["']([^"']*main[^"']*)["']/i
    ];
    
    for (const pattern of dashboardPatterns) {
      const match = content.match(pattern);
      if (match) {
        const url = match[1];
        if (url.startsWith('http')) {
          return url;
        } else {
          return new URL(url, originalUrl).toString();
        }
      }
    }
    
    // Default to original URL
    return originalUrl;
  }
}

module.exports = new AutoLoginController();
