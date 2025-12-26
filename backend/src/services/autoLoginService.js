const axios = require('axios');
const AppCredential = require('../models/AppCredential');
const App = require('../models/App');
const User = require('../models/User');

class AutoLoginService {
  constructor() {
    this.timeout = 15000; // 15 second timeout
    this.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
  }

  async performAutoLogin(userId, appId) {
    try {
      console.log(`🚀 Starting auto-login for user ${userId} to app ${appId}`);

      const [user, app, credential] = await Promise.all([
        User.findById(userId),
        App.findById(appId),
        AppCredential.getUserAppCredential(userId, appId)
      ]);

      if (!user) throw new Error('User not found');
      if (!app) throw new Error('Application not found');
      if (!app.isActive) throw new Error('Application is not active');
      if (!credential) throw new Error('No credentials found for this user and application');
      if (!credential.isActive) throw new Error('Credentials are not active');
      
      const { username, password } = credential.getDecryptedCredentials();

      console.log(`✅ Auto-login prepared for user ${user.name} to app ${app.name}`);
      
      // Try to perform actual backend login
      const loginResult = await this.performBackendLogin(app, username, password);
      
      if (loginResult.success) {
        console.log(`🎉 Backend login successful for ${app.name}`);
        return {
          success: true,
          redirectUrl: loginResult.redirectUrl || app.appUrl,
          sessionToken: loginResult.sessionToken,
          cookies: loginResult.cookies,
          credentials: {
            username: username,
            password: password
          },
          message: 'Auto-login completed successfully',
          loginMethod: 'backend'
        };
      } else {
        console.log(`⚠️ Backend login failed, falling back to credential passing for ${app.name}`);
        return {
          success: true,
          redirectUrl: app.appUrl,
          credentials: {
            username: username,
            password: password
          },
          message: 'Auto-login credentials prepared (backend login not available)',
          loginMethod: 'credential-passing'
        };
      }

    } catch (error) {
      console.error(`❌ Auto-login failed for user ${userId} to app ${appId}:`, error.message);
      
      // Provide more specific error messages
      let errorMessage = error.message;
      if (error.message === 'User not found') {
        errorMessage = 'User account not found. Please contact your administrator.';
      } else if (error.message === 'Application not found') {
        errorMessage = 'Application not found. This app may have been removed or is no longer available.';
      } else if (error.message === 'Application is not active') {
        errorMessage = 'This application is currently inactive. Please contact your administrator.';
      } else if (error.message === 'No credentials found for this user and application') {
        errorMessage = 'No saved credentials found. Please add your login details for this application.';
      } else if (error.message === 'Credentials are not active') {
        errorMessage = 'Your credentials for this application are inactive. Please update your login details.';
      } else if (error.message.includes('Failed to decrypt') || error.message.includes('corrupted') || error.message.includes('different key')) {
        errorMessage = 'Your saved credentials are corrupted or encrypted with a different key. Please delete and re-add your login details for this application.';
      }
      
      return {
        success: false,
        error: errorMessage,
        redirectUrl: null
      };
    }
  }

  async performBackendLogin(app, username, password) {
    try {
      console.log(`🔐 Attempting backend login for ${app.name}...`);
      console.log(`🌐 Target URL: ${app.appUrl}`);
      
      // Create axios instance with proper configuration
      const axiosInstance = axios.create({
        timeout: this.timeout,
        maxRedirects: 5,
        headers: {
          'User-Agent': this.userAgent,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.5',
          'Accept-Encoding': 'gzip, deflate',
          'Connection': 'keep-alive',
          'Upgrade-Insecure-Requests': '1'
        }
      });

      // Step 1: Check if app has SSO integration endpoint
      const ssoEndpoint = await this.checkSSOIntegration(app, axiosInstance);
      if (ssoEndpoint) {
        console.log(`🎯 Found SSO integration endpoint: ${ssoEndpoint}`);
        return await this.performSSOLogin(app, username, password, ssoEndpoint, axiosInstance);
      }

      // Step 2: Get the login page to extract any required tokens/forms
      console.log(`📥 Fetching login page: ${app.appUrl}`);
      const loginPageResponse = await axiosInstance.get(app.appUrl);
      const loginPageHtml = loginPageResponse.data;
      
      console.log(`📄 Page loaded successfully (${loginPageHtml.length} characters)`);
      console.log(`🔍 Looking for forms in HTML...`);
      
      // Debug: Check if page contains common login indicators
      const hasPasswordField = loginPageHtml.includes('type="password"');
      const hasLoginForm = loginPageHtml.toLowerCase().includes('login') || loginPageHtml.toLowerCase().includes('signin');
      const hasFormTag = loginPageHtml.includes('<form');
      
      console.log(`🔍 Page analysis:`);
      console.log(`   - Contains password field: ${hasPasswordField}`);
      console.log(`   - Contains login indicators: ${hasLoginForm}`);
      console.log(`   - Contains form tags: ${hasFormTag}`);
      
      // Extract login form details with enhanced detection
      const formData = this.extractLoginFormEnhanced(loginPageHtml, app.appUrl);
      
      if (!formData) {
        console.log('⚠️ Could not extract login form, trying enhanced login methods...');
        
        // Try enhanced login methods
        const loginResult = await this.tryEnhancedLoginMethods(app, username, password, axiosInstance);
        if (loginResult.success) {
          return loginResult;
        }
        
        console.log('⚠️ All login attempts failed, falling back to credential passing');
        return { success: false, reason: 'No working login method found' };
      }

      // Step 3: Perform login POST request with extracted form data
      console.log(`📤 Submitting login form to: ${formData.action}`);
      console.log(`📋 Form data:`, Object.keys(formData.data).map(key => `${key}=${formData.data[key] === 'USERNAME_PLACEHOLDER' ? 'USERNAME' : formData.data[key] === 'PASSWORD_PLACEHOLDER' ? 'PASSWORD' : formData.data[key]}`));
      
      // Replace placeholders with actual credentials
      const submitData = { ...formData.data };
      for (const key in submitData) {
        if (submitData[key] === 'USERNAME_PLACEHOLDER') {
          submitData[key] = username;
        } else if (submitData[key] === 'PASSWORD_PLACEHOLDER') {
          submitData[key] = password;
        }
      }
      
      const loginResponse = await axiosInstance.post(formData.action, submitData, {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': app.appUrl,
          'Origin': new URL(app.appUrl).origin
        },
        validateStatus: (status) => status < 400, // Accept redirects
        maxRedirects: 0 // Handle redirects manually
      });

      // Step 4: Check if login was successful
      const isLoginSuccessful = this.checkLoginSuccess(loginResponse, app);
      
      if (isLoginSuccessful) {
        console.log(`✅ Backend login successful for ${app.name}`);
        
        // Extract session information
        const sessionToken = this.extractSessionToken(loginResponse);
        const cookies = this.extractCookies(loginResponse);
        const redirectUrl = loginResponse.headers.location || app.appUrl;
        
        return {
          success: true,
          redirectUrl: redirectUrl,
          sessionToken: sessionToken,
          cookies: cookies
        };
      } else {
        console.log(`❌ Backend login failed for ${app.name}`);
        return { success: false, reason: 'Login credentials rejected' };
      }

    } catch (error) {
      console.error(`❌ Backend login error for ${app.name}:`, error.message);
      return { success: false, reason: error.message };
    }
  }

  extractLoginForm(html, baseUrl) {
    try {
      console.log('🔍 Analyzing login page for form extraction...');
      
      // Enhanced form detection patterns
      const formPatterns = [
        // Standard login forms with action
        /<form[^>]*action=["']([^"']*)["'][^>]*>[\s\S]*?<\/form>/gi,
        // Forms with login-related classes/ids
        /<form[^>]*(?:class|id)=["'][^"']*(?:login|signin|auth)["'][^>]*>[\s\S]*?<\/form>/gi,
        // Forms containing password fields
        /<form[^>]*>[\s\S]*?<input[^>]*type=["']password["'][^>]*>[\s\S]*?<\/form>/gi,
        // Any form with input fields
        /<form[^>]*>[\s\S]*?<\/form>/gi
      ];

      let formHtml = null;
      let formPattern = null;
      
      for (let i = 0; i < formPatterns.length; i++) {
        const pattern = formPatterns[i];
        const matches = html.match(pattern);
        if (matches && matches.length > 0) {
          // Find the best form (prefer ones with action or password fields)
          for (const match of matches) {
            if (match.includes('action=') || match.includes('type="password"')) {
              formHtml = match;
              formPattern = i;
              break;
            }
          }
          if (formHtml) break;
          
          // If no specific form found, use the first one
          if (!formHtml) {
            formHtml = matches[0];
            formPattern = i;
          }
        }
      }

      if (!formHtml) {
        console.log('⚠️ No forms found in HTML');
        console.log('📄 HTML preview:', html.substring(0, 500) + '...');
        return null;
      }

      console.log(`✅ Found form using pattern ${formPattern}`);
      console.log('📋 Form HTML preview:', formHtml.substring(0, 200) + '...');

      // Extract form action - try multiple approaches
      let action = '';
      const actionMatch = formHtml.match(/action=["']([^"']*)["']/i);
      if (actionMatch) {
        action = actionMatch[1];
      } else {
        // If no action, assume POST to current page
        action = baseUrl;
      }
      
      const fullAction = action.startsWith('http') ? action : new URL(action, baseUrl).toString();
      console.log(`🎯 Form action: ${fullAction}`);

      // Extract form fields with enhanced detection
      const fieldMatches = formHtml.match(/<input[^>]*>/gi) || [];
      const formData = {};
      
      console.log(`🔍 Found ${fieldMatches.length} input fields`);

      for (const field of fieldMatches) {
        const nameMatch = field.match(/name=["']([^"']*)["']/i);
        const valueMatch = field.match(/value=["']([^"']*)["']/i);
        const typeMatch = field.match(/type=["']([^"']*)["']/i);
        const idMatch = field.match(/id=["']([^"']*)["']/i);
        
        if (nameMatch) {
          const name = nameMatch[1];
          const value = valueMatch ? valueMatch[1] : '';
          const type = typeMatch ? typeMatch[1].toLowerCase() : 'text';
          const id = idMatch ? idMatch[1] : '';
          
          console.log(`📝 Field: name="${name}", type="${type}", id="${id}"`);
          
          // Handle different field types
          if (type === 'hidden') {
            // Keep all hidden fields (CSRF tokens, etc.)
            formData[name] = value;
            console.log(`🔒 Hidden field: ${name} = ${value.substring(0, 20)}...`);
          } else if (type === 'text' || type === 'email') {
            // Username/email fields
            if (name.toLowerCase().includes('user') || 
                name.toLowerCase().includes('email') || 
                name.toLowerCase().includes('login') ||
                name.toLowerCase().includes('username') ||
                id.toLowerCase().includes('user') ||
                id.toLowerCase().includes('email') ||
                id.toLowerCase().includes('login')) {
              formData[name] = 'USERNAME_PLACEHOLDER';
              console.log(`👤 Username field: ${name}`);
            } else {
              formData[name] = value;
            }
          } else if (type === 'password') {
            formData[name] = 'PASSWORD_PLACEHOLDER';
            console.log(`🔑 Password field: ${name}`);
          } else {
            formData[name] = value;
          }
        }
      }

      console.log(`📊 Form data prepared with ${Object.keys(formData).length} fields`);
      console.log('🔧 Form data keys:', Object.keys(formData));

      return {
        action: fullAction,
        data: formData
      };

    } catch (error) {
      console.error('❌ Error extracting login form:', error);
      console.error('📄 HTML that caused error:', html.substring(0, 1000));
      return null;
    }
  }

  checkLoginSuccess(response, app) {
    try {
      // Check for redirect to dashboard/home page
      if (response.status >= 300 && response.status < 400) {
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
        'account',
        'home'
      ];

      const failureIndicators = [
        'invalid',
        'incorrect',
        'failed',
        'error',
        'login',
        'signin'
      ];

      const contentLower = content.toLowerCase();
      
      // Check for failure indicators first
      for (const indicator of failureIndicators) {
        if (contentLower.includes(indicator)) {
          return false;
        }
      }

      // Check for success indicators
      for (const indicator of successIndicators) {
        if (contentLower.includes(indicator)) {
          return true;
        }
      }

      // If no clear indicators, assume success if we got a 200 response
      return response.status === 200;

    } catch (error) {
      console.error('Error checking login success:', error);
      return false;
    }
  }

  extractSessionToken(response) {
    try {
      // Try to extract session token from cookies
      const cookies = response.headers['set-cookie'] || [];
      for (const cookie of cookies) {
        if (cookie.includes('session') || cookie.includes('token') || cookie.includes('auth')) {
          return cookie.split(';')[0];
        }
      }
      return null;
    } catch (error) {
      return null;
    }
  }

  extractCookies(response) {
    try {
      return response.headers['set-cookie'] || [];
    } catch (error) {
      return [];
    }
  }

  // Check if app has SSO integration endpoint
  async checkSSOIntegration(app, axiosInstance) {
    try {
      const ssoEndpoints = [
        '/api/sso/login',
        '/sso/login',
        '/auth/sso',
        '/api/auth/sso',
        '/sso/authenticate'
      ];

      for (const endpoint of ssoEndpoints) {
        try {
          const ssoUrl = new URL(endpoint, app.appUrl).toString();
          const response = await axiosInstance.get(ssoUrl, { 
            timeout: 5000,
            validateStatus: (status) => status < 500 
          });
          
          if (response.status === 200 || response.status === 401) {
            console.log(`✅ Found SSO endpoint: ${ssoUrl}`);
            return ssoUrl;
          }
        } catch (error) {
          // Continue to next endpoint
          continue;
        }
      }
      
      return null;
    } catch (error) {
      console.log('⚠️ Error checking SSO integration:', error.message);
      return null;
    }
  }

  // Perform SSO login using JWT token
  async performSSOLogin(app, username, password, ssoEndpoint, axiosInstance) {
    try {
      console.log(`🎯 Performing SSO login for ${app.name}`);
      
      // Generate JWT token for SSO authentication
      const jwt = require('jsonwebtoken');
      const ssoToken = jwt.sign(
        { 
          sub: username,
          username: username,
          timestamp: Date.now(),
          source: 'sso-portal'
        },
        process.env.JWT_SECRET || 'sso-secret-key',
        { expiresIn: '15m' }
      );

      // Try SSO login with JWT token
      const ssoResponse = await axiosInstance.post(ssoEndpoint, {
        token: ssoToken,
        username: username,
        password: password
      }, {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${ssoToken}`
        },
        validateStatus: (status) => status < 400
      });

      if (ssoResponse.status === 200) {
        console.log(`✅ SSO login successful for ${app.name}`);
        return {
          success: true,
          redirectUrl: ssoResponse.data.redirectUrl || app.appUrl,
          sessionToken: ssoToken,
          cookies: this.extractCookies(ssoResponse)
        };
      } else {
        console.log(`❌ SSO login failed for ${app.name}`);
        return { success: false, reason: 'SSO authentication failed' };
      }
    } catch (error) {
      console.error(`❌ SSO login error for ${app.name}:`, error.message);
      return { success: false, reason: error.message };
    }
  }

  // Enhanced form extraction with better detection
  extractLoginFormEnhanced(html, baseUrl) {
    try {
      console.log('🔍 Enhanced form extraction analysis...');
      
      // Enhanced form detection patterns
      const formPatterns = [
        // Standard login forms with action
        /<form[^>]*action=["']([^"']*)["'][^>]*>[\s\S]*?<\/form>/gi,
        // Forms with login-related classes/ids
        /<form[^>]*(?:class|id)=["'][^"']*(?:login|signin|auth)["'][^>]*>[\s\S]*?<\/form>/gi,
        // Forms containing password fields
        /<form[^>]*>[\s\S]*?<input[^>]*type=["']password["'][^>]*>[\s\S]*?<\/form>/gi,
        // Any form with input fields
        /<form[^>]*>[\s\S]*?<\/form>/gi
      ];

      let formHtml = null;
      let formPattern = null;
      
      for (let i = 0; i < formPatterns.length; i++) {
        const pattern = formPatterns[i];
        const matches = html.match(pattern);
        if (matches && matches.length > 0) {
          // Find the best form (prefer ones with action or password fields)
          for (const match of matches) {
            if (match.includes('action=') || match.includes('type="password"')) {
              formHtml = match;
              formPattern = i;
              break;
            }
          }
          if (formHtml) break;
          
          // If no specific form found, use the first one
          if (!formHtml) {
            formHtml = matches[0];
            formPattern = i;
          }
        }
      }

      if (!formHtml) {
        console.log('⚠️ No forms found in HTML');
        return null;
      }

      console.log(`✅ Found form using pattern ${formPattern}`);

      // Extract form action - try multiple approaches
      let action = '';
      const actionMatch = formHtml.match(/action=["']([^"']*)["']/i);
      if (actionMatch) {
        action = actionMatch[1];
      } else {
        // If no action, assume POST to current page
        action = baseUrl;
      }
      
      const fullAction = action.startsWith('http') ? action : new URL(action, baseUrl).toString();
      console.log(`🎯 Form action: ${fullAction}`);

      // Extract form fields with enhanced detection
      const fieldMatches = formHtml.match(/<input[^>]*>/gi) || [];
      const formData = {};
      
      console.log(`🔍 Found ${fieldMatches.length} input fields`);

      for (const field of fieldMatches) {
        const nameMatch = field.match(/name=["']([^"']*)["']/i);
        const valueMatch = field.match(/value=["']([^"']*)["']/i);
        const typeMatch = field.match(/type=["']([^"']*)["']/i);
        const idMatch = field.match(/id=["']([^"']*)["']/i);
        
        if (nameMatch) {
          const name = nameMatch[1];
          const value = valueMatch ? valueMatch[1] : '';
          const type = typeMatch ? typeMatch[1].toLowerCase() : 'text';
          const id = idMatch ? idMatch[1] : '';
          
          console.log(`📝 Field: name="${name}", type="${type}", id="${id}"`);
          
          // Handle different field types
          if (type === 'hidden') {
            // Keep all hidden fields (CSRF tokens, etc.)
            formData[name] = value;
            console.log(`🔒 Hidden field: ${name} = ${value.substring(0, 20)}...`);
          } else if (type === 'text' || type === 'email') {
            // Username/email fields
            if (name.toLowerCase().includes('user') || 
                name.toLowerCase().includes('email') || 
                name.toLowerCase().includes('login') ||
                name.toLowerCase().includes('username') ||
                id.toLowerCase().includes('user') ||
                id.toLowerCase().includes('email') ||
                id.toLowerCase().includes('login')) {
              formData[name] = 'USERNAME_PLACEHOLDER';
              console.log(`👤 Username field: ${name}`);
            } else {
              formData[name] = value;
            }
          } else if (type === 'password') {
            formData[name] = 'PASSWORD_PLACEHOLDER';
            console.log(`🔑 Password field: ${name}`);
          } else {
            formData[name] = value;
          }
        }
      }

      console.log(`📊 Form data prepared with ${Object.keys(formData).length} fields`);

      return {
        action: fullAction,
        data: formData
      };

    } catch (error) {
      console.error('❌ Error extracting login form:', error);
      return null;
    }
  }

  // Enhanced login methods for different application types
  async tryEnhancedLoginMethods(app, username, password, axiosInstance) {
    try {
      console.log('🔄 Trying enhanced login methods...');
      
      // Method 1: Try common login endpoints
      const commonEndpoints = [
        '/login',
        '/signin',
        '/auth/login',
        '/user/login',
        '/account/login',
        '/api/login',
        '/api/auth/login'
      ];
      
      for (const endpoint of commonEndpoints) {
        try {
          const loginUrl = new URL(endpoint, app.appUrl).toString();
          console.log(`🔄 Trying common endpoint: ${loginUrl}`);
          
          // Try both GET and POST methods
          const methods = [
            { method: 'post', data: { username, password, email: username } },
            { method: 'post', data: { user: username, pass: password } },
            { method: 'post', data: { login: username, password } }
          ];
          
          for (const method of methods) {
            try {
              const response = await axiosInstance[method.method](loginUrl, method.data, {
                headers: {
                  'Content-Type': 'application/x-www-form-urlencoded',
                  'Referer': app.appUrl,
                  'Origin': new URL(app.appUrl).origin
                },
                validateStatus: (status) => status < 400,
                maxRedirects: 0
              });
              
              const isLoginSuccessful = this.checkLoginSuccess(response, app);
              if (isLoginSuccessful) {
                console.log(`✅ Login successful via ${method.method.toUpperCase()} to ${endpoint}`);
                return {
                  success: true,
                  redirectUrl: response.headers.location || app.appUrl,
                  sessionToken: this.extractSessionToken(response),
                  cookies: this.extractCookies(response)
                };
              }
            } catch (error) {
              continue;
            }
          }
        } catch (error) {
          console.log(`❌ Endpoint ${endpoint} failed:`, error.message);
          continue;
        }
      }
      
      // Method 2: Try JSON API endpoints
      const jsonEndpoints = [
        '/api/auth',
        '/api/login',
        '/auth',
        '/login'
      ];
      
      for (const endpoint of jsonEndpoints) {
        try {
          const loginUrl = new URL(endpoint, app.appUrl).toString();
          console.log(`🔄 Trying JSON endpoint: ${loginUrl}`);
          
          const response = await axiosInstance.post(loginUrl, {
            username: username,
            password: password,
            email: username
          }, {
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            validateStatus: (status) => status < 400
          });
          
          if (response.status === 200 && response.data) {
            console.log(`✅ JSON login successful via ${endpoint}`);
            return {
              success: true,
              redirectUrl: response.data.redirectUrl || app.appUrl,
              sessionToken: response.data.token || response.data.accessToken,
              cookies: this.extractCookies(response)
            };
          }
        } catch (error) {
          continue;
        }
      }
      
      return { success: false, reason: 'All enhanced methods failed' };
    } catch (error) {
      console.error('❌ Enhanced login methods error:', error.message);
      return { success: false, reason: error.message };
    }
  }

  // Simple method to test if an app supports auto-login
  async testAutoLoginCapability(appId) {
    try {
      const app = await App.findById(appId);
      if (!app) {
        return { supported: false, reason: 'App not found' };
      }

      // For now, we'll assume all apps support auto-login
      // In the future, this could check for specific app configurations
      return { 
        supported: true, 
        reason: 'Auto-login supported',
        method: 'credential-passing'
      };
    } catch (error) {
      return { 
        supported: false, 
        reason: `Error checking capability: ${error.message}` 
      };
    }
  }
}

module.exports = new AutoLoginService();