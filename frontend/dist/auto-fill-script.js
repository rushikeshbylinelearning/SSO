// Enhanced Auto-fill script for SSO applications
// This script can be injected into external applications to auto-fill credentials

(function() {
  'use strict';
  
  console.log('🔧 Enhanced SSO Auto-fill script loaded');

  const currentScript = document.currentScript;
  const allowedOrigins = new Set();

  if (currentScript) {
    const attr = currentScript.getAttribute('data-allowed-origins');
    if (attr) {
      attr.split(',').map(origin => origin.trim()).filter(Boolean).forEach(origin => {
        try {
          const normalized = new URL(origin, window.location.href).origin;
          allowedOrigins.add(normalized);
        } catch (_error) {
          console.warn('[SSO Auto-fill] Ignoring invalid origin provided in data-allowed-origins:', origin);
        }
      });
    }

    // Always include the script's own origin if possible
    if (currentScript.src) {
      try {
        const scriptOrigin = new URL(currentScript.src, window.location.href).origin;
        allowedOrigins.add(scriptOrigin);
      } catch (_error) {
        // Ignore malformed script src
      }
    }
  }

  const isOriginAllowed = (origin) => {
    if (!allowedOrigins.size) {
      return true;
    }
    return allowedOrigins.has(origin);
  };
  
  // Enhanced function to inject credentials with better form detection
  function injectCredentials(credentials) {
    if (!credentials || !credentials.username || !credentials.password) {
      console.log('⚠️ No valid credentials provided');
      return false;
    }

    console.log('🔑 Attempting to auto-fill credentials...');

    // Enhanced selectors for better compatibility
    const usernameSelectors = [
      // Standard selectors
      'input[type="email"]',
      'input[type="text"]',
      'input[name="username"]',
      'input[name="email"]',
      'input[name="login"]',
      'input[name="user"]',
      'input[id="username"]',
      'input[id="email"]',
      'input[id="login"]',
      'input[id="user"]',
      // Placeholder-based selectors
      'input[placeholder*="email" i]',
      'input[placeholder*="username" i]',
      'input[placeholder*="login" i]',
      'input[placeholder*="user" i]',
      // Class-based selectors
      'input.username',
      'input.email',
      'input.login',
      // Data attribute selectors
      'input[data-testid*="username" i]',
      'input[data-testid*="email" i]',
      'input[data-testid*="login" i]',
      // Form field selectors
      'form input[type="text"]:first-of-type',
      'form input[type="email"]:first-of-type'
    ];

    const passwordSelectors = [
      'input[type="password"]',
      'input[name="password"]',
      'input[name="pass"]',
      'input[id="password"]',
      'input[id="pass"]',
      'input[placeholder*="password" i]',
      'input[placeholder*="pass" i]',
      'input.password',
      'input[data-testid*="password" i]',
      'form input[type="password"]'
    ];

    let usernameField = null;
    let passwordField = null;

    // Try to find username field with enhanced detection
    for (const selector of usernameSelectors) {
      const fields = document.querySelectorAll(selector);
      for (const field of fields) {
        // Check if field is visible and not disabled
        if (field.offsetParent !== null && !field.disabled && !field.readOnly) {
          usernameField = field;
          console.log('✅ Found username field:', selector);
          break;
        }
      }
      if (usernameField) break;
    }

    // Try to find password field
    for (const selector of passwordSelectors) {
      const fields = document.querySelectorAll(selector);
      for (const field of fields) {
        if (field.offsetParent !== null && !field.disabled && !field.readOnly) {
          passwordField = field;
          console.log('✅ Found password field:', selector);
          break;
        }
      }
      if (passwordField) break;
    }

    if (usernameField && passwordField) {
      // Enhanced field filling with proper event triggering
      fillField(usernameField, credentials.username);
      fillField(passwordField, credentials.password);

      console.log('✅ Credentials auto-filled successfully');
      
      // Show a notification
      showNotification('Credentials auto-filled! You can now click the login button.');
      
      // Try to find and click login button
      tryAutoLogin();
      
      return true;
    } else {
      console.log('⚠️ Could not find login form fields');
      console.log('Available inputs:', Array.from(document.querySelectorAll('input')).map(input => ({
        type: input.type,
        name: input.name,
        id: input.id,
        placeholder: input.placeholder,
        visible: input.offsetParent !== null
      })));
      return false;
    }
  }

  // Enhanced field filling function
  function fillField(field, value) {
    // Focus the field first
    field.focus();
    
    // Clear existing value
    field.value = '';
    
    // Set the new value
    field.value = value;
    
    // Trigger comprehensive events
    const events = ['input', 'change', 'keyup', 'keydown', 'blur'];
    events.forEach(eventType => {
      field.dispatchEvent(new Event(eventType, { bubbles: true, cancelable: true }));
    });
    
    // Trigger React/Vue/Angular specific events
    if (field._valueTracker) {
      field._valueTracker.setValue('');
      field._valueTracker.setValue(value);
    }
    
    // Trigger custom events for modern frameworks
    field.dispatchEvent(new CustomEvent('input', { detail: { value } }));
    field.dispatchEvent(new CustomEvent('change', { detail: { value } }));
  }

  // Helper function to find buttons by text content (replaces jQuery :contains())
  function findButtonByText(textPatterns) {
    const buttons = document.querySelectorAll('button, input[type="submit"], input[type="button"]');
    const lowerPatterns = textPatterns.map(p => p.toLowerCase());
    
    for (const button of buttons) {
      const buttonText = (button.textContent || button.value || button.innerText || '').toLowerCase();
      const buttonId = (button.id || '').toLowerCase();
      const buttonClass = (button.className || '').toLowerCase();
      
      for (const pattern of lowerPatterns) {
        if (buttonText.includes(pattern) || buttonId.includes(pattern) || buttonClass.includes(pattern)) {
          if (button.offsetParent !== null && !button.disabled) {
            return button;
          }
        }
      }
    }
    return null;
  }

  // Try to automatically submit the form
  function tryAutoLogin() {
    const loginButtonSelectors = [
      'button[type="submit"]',
      'input[type="submit"]',
      'button.login',
      'button.signin',
      'button[data-testid*="login"]',
      'button[data-testid*="submit"]',
      'form button[type="submit"]',
      'form input[type="submit"]'
    ];

    // First, try standard CSS selectors
    for (const selector of loginButtonSelectors) {
      const button = document.querySelector(selector);
      if (button && button.offsetParent !== null && !button.disabled) {
        console.log('🔍 Found login button:', selector);
        
        // Wait a moment before clicking to ensure fields are filled
        setTimeout(() => {
          try {
            button.click();
            console.log('✅ Auto-login button clicked');
            showNotification('Auto-login attempted! Please wait...');
          } catch (error) {
            console.log('⚠️ Could not click login button:', error.message);
          }
        }, 500);
        
        return true;
      }
    }
    
    // If no button found with selectors, try finding by text content
    const textPatterns = ['login', 'sign in', 'log in', 'enter', 'submit'];
    const buttonByText = findButtonByText(textPatterns);
    if (buttonByText) {
      console.log('🔍 Found login button by text content');
      
      setTimeout(() => {
        try {
          buttonByText.click();
          console.log('✅ Auto-login button clicked');
          showNotification('Auto-login attempted! Please wait...');
        } catch (error) {
          console.log('⚠️ Could not click login button:', error.message);
        }
      }, 500);
      
      return true;
    }
    
    console.log('⚠️ No login button found for auto-submission');
    return false;
  }

  // Function to show notification
  function showNotification(message) {
    // Create a simple notification
    const notification = document.createElement('div');
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: #4CAF50;
      color: white;
      padding: 15px 20px;
      border-radius: 5px;
      z-index: 10000;
      font-family: Arial, sans-serif;
      font-size: 14px;
      box-shadow: 0 4px 6px rgba(0,0,0,0.1);
    `;
    notification.textContent = message;
    document.body.appendChild(notification);
    
    // Remove after 5 seconds
    setTimeout(() => {
      if (notification.parentNode) {
        notification.parentNode.removeChild(notification);
      }
    }, 5000);
  }

  // Check for credentials in URL parameters
  function checkForCredentialsInURL() {
    const urlParams = new URLSearchParams(window.location.search);
    const credentialsParam = urlParams.get('sso_credentials');
    
    if (credentialsParam) {
      try {
        const credentials = JSON.parse(atob(credentialsParam));
        console.log('🔑 Found SSO credentials in URL');
        
        // Remove the parameter from URL
        urlParams.delete('sso_credentials');
        const newUrl = window.location.pathname + (urlParams.toString() ? '?' + urlParams.toString() : '');
        window.history.replaceState({}, '', newUrl);
        
        return credentials;
      } catch (error) {
        console.error('❌ Failed to parse credentials from URL:', error);
      }
    }
    
    return null;
  }

  // Check for credentials in localStorage
  function checkForCredentialsInStorage() {
    try {
      const stored = localStorage.getItem('sso_credentials');
      if (stored) {
        const credentials = JSON.parse(stored);
        // Check if credentials are not too old (5 minutes)
        if (Date.now() - credentials.timestamp < 5 * 60 * 1000) {
          console.log('🔑 Found SSO credentials in localStorage');
          return credentials;
        } else {
          // Remove old credentials
          localStorage.removeItem('sso_credentials');
        }
      }
    } catch (error) {
      console.error('❌ Failed to parse credentials from localStorage:', error);
    }
    
    // Check sessionStorage as fallback
    try {
      const stored = sessionStorage.getItem('autoFillCredentials');
      if (stored) {
        const credentials = JSON.parse(stored);
        console.log('🔑 Found SSO credentials in sessionStorage');
        return credentials;
      }
    } catch (error) {
      console.error('❌ Failed to parse credentials from sessionStorage:', error);
    }
    
    return null;
  }

  // Main auto-fill function
  function autoFill() {
    // Check URL first
    let credentials = checkForCredentialsInURL();
    
    // If not found in URL, check localStorage
    if (!credentials) {
      credentials = checkForCredentialsInStorage();
    }
    
    if (credentials) {
      // Try to fill immediately
      if (injectCredentials(credentials)) {
        return true;
      }
      
      // If not successful, wait for page to load and try again
      setTimeout(() => {
        injectCredentials(credentials);
      }, 1000);
      
      // Try again after a longer delay
      setTimeout(() => {
        injectCredentials(credentials);
      }, 3000);
      
      return true;
    }
    
    return false;
  }

  // Run auto-fill when script loads
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoFill);
  } else {
    autoFill();
  }

  // Also try when window loads
  window.addEventListener('load', () => {
    setTimeout(autoFill, 500);
  });

  // Expose function globally for manual use
  window.ssoAutoFill = autoFill;

  const handleCredentialMessage = (event) => {
    if (!event || !event.data) {
      return;
    }

    const { data } = event;

    if (typeof data !== 'object') {
      return;
    }

    if (data.type !== 'SSO_AUTO_FILL_REQUEST') {
      return;
    }

    if (!isOriginAllowed(event.origin)) {
      console.warn('[SSO Auto-fill] Ignoring credential request from unauthorized origin:', event.origin);
      return;
    }

    const { credentials = {}, appId, requestId } = data;

    console.log('[SSO Auto-fill] Credential request received via postMessage');

    const success = injectCredentials(credentials);

    if (event.source && typeof event.source.postMessage === 'function') {
      try {
        event.source.postMessage({
          type: 'SSO_AUTO_FILL_RESULT',
          success,
          appId,
          requestId,
          timestamp: Date.now()
        }, event.origin);
      } catch (error) {
        console.warn('[SSO Auto-fill] Failed to send auto-fill result message:', error.message);
      }
    }
  };

  window.addEventListener('message', handleCredentialMessage, false);

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('message', handleCredentialMessage, false);
  });
  
  console.log('✅ SSO Auto-fill script ready. Use window.ssoAutoFill() to manually trigger.');
})();

