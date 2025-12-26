// /**
//  * Environment Configuration
//  * Handles different environments (development, production, staging)
//  */

// const config = {
//   development: {
//     apiUrl: '/api', // Use proxy in development
//     appTitle: 'SSO Portal (Development)',
//     debug: true,
//     proxyTarget: 'http://localhost:3001'
//   },
//   production: {
//     apiUrl: 'https://sso.bylinelms.com/api',
//     appTitle: 'SSO Portal',
//     debug: false,
//     proxyTarget: null
//   },
//   staging: {
//     apiUrl: 'https://staging-sso.bylinelms.com/api',
//     appTitle: 'SSO Portal (Staging)',
//     debug: true,
//     proxyTarget: null
//   }
// };

// // Get current environment
// const getEnvironment = () => {
//   // Check for explicit environment variable
//   if (import.meta.env.VITE_APP_ENV) {
//     return import.meta.env.VITE_APP_ENV;
//   }
  
//   // Check for build mode
//   if (import.meta.env.MODE === 'production') {
//     return 'production';
//   }
  
//   // Default to development
//   return 'development';
// };

// // Get configuration for current environment
// const getConfig = () => {
//   const env = getEnvironment();
//   const baseConfig = config[env] || config.development;
  
//   // In development, always use proxy unless explicitly overridden
//   if (import.meta.env.DEV && !import.meta.env.VITE_API_URL) {
//     return {
//       ...baseConfig,
//       apiUrl: '/api', // Force proxy in development
//       appTitle: import.meta.env.VITE_APP_TITLE || baseConfig.appTitle,
//       debug: import.meta.env.VITE_DEBUG === 'true' || baseConfig.debug
//     };
//   }
  
//   // Override with environment variables if provided
//   return {
//     ...baseConfig,
//     apiUrl: import.meta.env.VITE_API_URL || baseConfig.apiUrl,
//     appTitle: import.meta.env.VITE_APP_TITLE || baseConfig.appTitle,
//     debug: import.meta.env.VITE_DEBUG === 'true' || baseConfig.debug
//   };
// };

// // Export configuration
// export const environmentConfig = getConfig();

// // Log configuration in development
// if (import.meta.env.DEV) {
//   console.log('🌍 Environment Configuration:');
//   console.log('   Mode:', import.meta.env.MODE);
//   console.log('   DEV flag:', import.meta.env.DEV);
//   console.log('   VITE_API_URL:', import.meta.env.VITE_API_URL);
//   console.log('   Environment:', getEnvironment());
//   console.log('   API URL:', environmentConfig.apiUrl);
//   console.log('   Debug:', environmentConfig.debug);
// }

// export default environmentConfig;


/**
 * Environment Configuration
 * Handles different environments (development, production, staging)
 */

const config = {
  development: {
    apiUrl: '/api', // Use proxy in development
    appTitle: 'SSO Portal (Development)',
    debug: true,
    proxyTarget: 'http://localhost:3003'
  },
  production: {
    apiUrl: '/api', // CRITICAL: Always use relative path for nginx proxy in production
    appTitle: 'SSO Portal',
    debug: false,
    proxyTarget: null
  },
  staging: {
    apiUrl: 'https://staging-sso.bylinelms.com/api',
    appTitle: 'SSO Portal (Staging)',
    debug: true,
    proxyTarget: null
  }
};

// Get current environment
const getEnvironment = () => {
  // Check for explicit environment variable
  if (import.meta.env.VITE_APP_ENV) {
    return import.meta.env.VITE_APP_ENV;
  }
  
  // Check for build mode
  if (import.meta.env.MODE === 'production') {
    return 'production';
  }
  
  // Default to development
  return 'development';
};

// Get configuration for current environment
const getConfig = () => {
  const env = getEnvironment();
  const baseConfig = config[env] || config.development;
  
  // CRITICAL: Check if we're in development mode (running `npm run dev`)
  // import.meta.env.DEV is true only when running vite dev server
  // import.meta.env.PROD is true only when running production build
  const isDevelopment = import.meta.env.DEV === true;
  const isProduction = import.meta.env.PROD === true || import.meta.env.MODE === 'production';
  
  // In development mode (npm run dev), ALWAYS use the proxy path
  if (isDevelopment) {
    return {
      ...baseConfig,
      apiUrl: '/api', // Force proxy in development
      appTitle: import.meta.env.VITE_APP_TITLE || baseConfig.appTitle,
      debug: import.meta.env.VITE_DEBUG === 'true' || baseConfig.debug
    };
  }
  
  // For production builds, prioritize VITE_API_URL from environment variables
  // CRITICAL: Never use localhost in production builds
  let apiUrl;
  if (import.meta.env.VITE_API_URL) {
    // Use explicit environment variable if set
    // Note: api.js will convert same-origin absolute URLs to relative /api at runtime
    apiUrl = import.meta.env.VITE_API_URL;
  } else if (isProduction) {
    // Production build without VITE_API_URL - use production config
    apiUrl = config.production.apiUrl;
  } else {
    // Fallback to base config for the environment
    apiUrl = baseConfig.apiUrl;
  }
  
  // SAFETY CHECK: Never allow localhost in production
  if (isProduction && apiUrl && (apiUrl.includes('localhost') || apiUrl.includes('127.0.0.1'))) {
    console.error('⚠️ WARNING: localhost detected in production build! Using relative /api path instead.');
    apiUrl = '/api'; // Use relative path for nginx proxy
  }
  
  return {
    ...baseConfig,
    apiUrl: apiUrl,
    appTitle: import.meta.env.VITE_APP_TITLE || baseConfig.appTitle,
    debug: import.meta.env.VITE_DEBUG === 'true' || baseConfig.debug
  };
};

// Export configuration
export const environmentConfig = getConfig();

// Log configuration for debugging (only in development or if debug is enabled)
if ((import.meta.env.DEV || environmentConfig.debug) && typeof console !== 'undefined') {
  console.log('🌍 Environment Configuration:');
  console.log('   Mode:', import.meta.env.MODE);
  console.log('   DEV flag:', import.meta.env.DEV);
  console.log('   PROD flag:', import.meta.env.PROD);
  console.log('   VITE_API_URL:', import.meta.env.VITE_API_URL);
  console.log('   Environment:', getEnvironment());
  console.log('   API URL:', environmentConfig.apiUrl);
  console.log('   Debug:', environmentConfig.debug);
}

export default environmentConfig;