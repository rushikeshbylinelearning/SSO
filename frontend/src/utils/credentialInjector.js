// Utility to inject credentials into external applications
export const injectCredentials = (credentials) => {
  if (!credentials || !credentials.username || !credentials.password) {
    console.log('⚠️ No valid credentials provided for injection');
    return false;
  }

  try {
    // Look for common login form fields
    const usernameSelectors = [
      'input[type="email"]',
      'input[name="username"]',
      'input[name="email"]',
      'input[id="username"]',
      'input[id="email"]',
      'input[placeholder*="email" i]',
      'input[placeholder*="username" i]',
      'input[placeholder*="login" i]'
    ];

    const passwordSelectors = [
      'input[type="password"]',
      'input[name="password"]',
      'input[id="password"]',
      'input[placeholder*="password" i]'
    ];

    let usernameField = null;
    let passwordField = null;

    // Try to find username field
    for (const selector of usernameSelectors) {
      usernameField = document.querySelector(selector);
      if (usernameField) break;
    }

    // Try to find password field
    for (const selector of passwordSelectors) {
      passwordField = document.querySelector(selector);
      if (passwordField) break;
    }

    if (usernameField && passwordField) {
      // Fill the fields
      usernameField.value = credentials.username;
      passwordField.value = credentials.password;

      // Trigger change events
      usernameField.dispatchEvent(new Event('input', { bubbles: true }));
      usernameField.dispatchEvent(new Event('change', { bubbles: true }));
      passwordField.dispatchEvent(new Event('input', { bubbles: true }));
      passwordField.dispatchEvent(new Event('change', { bubbles: true }));

      console.log('✅ Credentials auto-filled successfully');
      return true;
    } else {
      console.log('⚠️ Could not find login form fields');
      return false;
    }
  } catch (error) {
    console.error('❌ Failed to inject credentials:', error);
    return false;
  }
};

// Check for credentials in URL parameters
export const checkForCredentialsInURL = () => {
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
};

// Auto-fill credentials when page loads
export const autoFillOnLoad = () => {
  // Check for credentials in URL
  const credentials = checkForCredentialsInURL();
  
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
};

