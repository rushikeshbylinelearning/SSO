  import axios from 'axios';
import { environmentConfig } from '../config/environment';

// CRITICAL: Force relative /api path in production for nginx proxy
// This MUST happen before axios.create() to ensure all requests use relative paths
function getBaseURL() {
  let baseURL = environmentConfig.apiUrl;
  
  // In production, ALWAYS use relative /api path regardless of config
  if (import.meta.env.PROD && typeof window !== 'undefined' && window.location) {
    // Force /api if we're on bylinelms.com domain
    if (window.location.hostname.includes('bylinelms.com')) {
      console.log('✅ Production: Forcing /api path for nginx proxy');
      return '/api';
    }
    
    // If baseURL is an absolute URL, convert to relative
    if (baseURL && typeof baseURL === 'string' && baseURL.startsWith('http')) {
      console.warn('⚠️ Absolute URL detected in production, converting to /api');
      return '/api';
    }
    
    // If baseURL contains localhost, force /api
    if (baseURL && (baseURL.includes('localhost') || baseURL.includes('127.0.0.1'))) {
      console.warn('⚠️ Localhost detected in production, forcing /api');
      return '/api';
    }
  }
  
  return baseURL;
}

const baseURL = getBaseURL();

// Only log in development mode
if (import.meta.env.DEV || environmentConfig.debug) {
  console.log('🔧 API baseURL configured as:', baseURL);
  console.log('🌍 Environment:', import.meta.env.MODE);
  console.log('🔧 Dev mode:', import.meta.env.DEV);
  console.log('🔧 PROD mode:', import.meta.env.PROD);
  console.log('🔧 VITE_API_URL:', import.meta.env.VITE_API_URL);
  console.log('🔧 Debug mode:', environmentConfig.debug);
}

// Log final baseURL in production for debugging
if (import.meta.env.PROD) {
  console.log('🔧 Final API baseURL:', baseURL);
}

const api = axios.create({
  baseURL,
  withCredentials: true,       // critical to send cookies
  headers: { 'Content-Type': 'application/json' }
});

// CRITICAL SECURITY: Request interceptor - Only send tokens in Authorization header
// DO NOT send tokens in query params, body, or cookies (unless explicitly intended)
api.interceptors.request.use(
  (config) => {
    // Get token from localStorage (if exists)
    const token = localStorage.getItem('sso_token') || localStorage.getItem('accessToken') || localStorage.getItem('token');
    
    // SECURITY: Only send token in Authorization header, never in query/body
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    
    // SECURITY: Remove any tokens from query params or body (legacy cleanup)
    if (config.params) {
      delete config.params.token;
      delete config.params.sso_token;
      delete config.params.accessToken;
    }
    
    if (config.data && typeof config.data === 'object') {
      // For /auth/sso-login, we may need to send sso_token in body (for SSO redirect flow)
      // But NOT for regular API calls
      if (!config.url?.includes('/auth/sso-login')) {
        delete config.data.token;
        delete config.data.accessToken;
        // Keep sso_token only for sso-login endpoint
      }
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// CRITICAL: Request interceptor to fix absolute URLs at runtime
// This catches any requests that might still have absolute URLs baked into the build
// NOTE: This runs AFTER the token interceptor above
api.interceptors.request.use(
  (config) => {
    // In production, ALWAYS force relative /api path for nginx proxy
    if (import.meta.env.PROD && typeof window !== 'undefined' && window.location) {
      // Check if we're on bylinelms.com domain
      const isBylinelmsDomain = window.location.hostname.includes('bylinelms.com');
      
      if (isBylinelmsDomain) {
        // CRITICAL: ALWAYS force baseURL to /api in production on bylinelms.com
        // This overrides any absolute URL that might be baked into the build
        const oldBaseURL = config.baseURL;
        config.baseURL = '/api';
        
        if (oldBaseURL && oldBaseURL !== '/api') {
          console.warn('🔧 Request Interceptor: Forcing baseURL from', oldBaseURL, '→ /api');
        }
        
        // If url is an absolute URL, extract just the path
        if (config.url && typeof config.url === 'string' && config.url.startsWith('http')) {
          try {
            const urlObj = new URL(config.url);
            const path = urlObj.pathname + urlObj.search;
            console.warn('🔧 Request Interceptor: Converting absolute URL', config.url, '→', path);
            config.url = path;
          } catch (e) {
            // If URL parsing fails, try to extract /api/... path
            const pathMatch = config.url.match(/\/api\/[^?]*(\?.*)?/);
            if (pathMatch) {
              console.warn('🔧 Request Interceptor: Extracting path from URL', config.url, '→', pathMatch[0]);
              config.url = pathMatch[0];
            }
          }
        }
        
        // Final safety: ensure url doesn't contain the domain
        if (config.url && typeof config.url === 'string' && config.url.includes('sso.bylinelms.com')) {
          const pathMatch = config.url.match(/\/api\/[^?]*(\?.*)?/);
          if (pathMatch) {
            console.warn('🔧 Request Interceptor: Removing domain from URL', config.url, '→', pathMatch[0]);
            config.url = pathMatch[0];
          }
        }
      }
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Axios Interceptor to handle authentication errors
api.interceptors.response.use(
  (response) => response, // If response is successful, just return it
  async (error) => {
    const originalRequest = error.config;

    // Handle 404 errors - this usually means the route doesn't exist or API URL is wrong
    if (error.response?.status === 404) {
      const requestUrl = error.config?.url || originalRequest?.url || 'unknown';
      const fullUrl = error.config?.baseURL ? `${error.config.baseURL}${requestUrl}` : requestUrl;
      console.error('❌ 404 Not Found:', {
        method: error.config?.method || 'unknown',
        url: requestUrl,
        fullUrl: fullUrl,
        baseURL: error.config?.baseURL || 'not set',
        message: 'Route not found. Check if API baseURL is correct and backend routes are registered.'
      });
      
      // If baseURL is an absolute URL in production, log a warning
      if (import.meta.env.PROD && error.config?.baseURL && error.config.baseURL.startsWith('http')) {
        console.error('⚠️ CRITICAL: API baseURL is an absolute URL in production!');
        console.error('⚠️ This should be a relative path (/api) for nginx proxy to work.');
        console.error('⚠️ Current baseURL:', error.config.baseURL);
        console.error('⚠️ Please rebuild the frontend with correct API configuration.');
      }
      
      return Promise.reject(error);
    }

    // Handle 429 (Too Many Requests) - don't retry, just show error
    if (error.response?.status === 429) {
      console.warn('Rate limit exceeded. Please wait before making more requests.');
      return Promise.reject(error);
    }

    // For /auth/me endpoint, if we get 401, it means the user is not authenticated
    // This is expected behavior, so we don't need to retry or redirect
    if (error.response?.status === 401 && originalRequest.url?.includes('/auth/me')) {
      // Just reject the promise - the calling code will handle this appropriately
      return Promise.reject(error);
    }

    // SECURITY: If the error is 401 (Unauthorized), clear tokens and redirect to login
    // DO NOT retry protected endpoints after authentication failure
    if (error.response?.status === 401 && !originalRequest.url?.includes('/auth/login') && !originalRequest.url?.includes('/auth/me')) {
      console.warn('❌ Unauthorized - clearing tokens and redirecting to login');
      
      // CRITICAL: Clear all tokens immediately on 401
      localStorage.removeItem('sso_token');
      localStorage.removeItem('accessToken');
      localStorage.removeItem('token');
      
      // Only redirect if we're not already on the login page
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
      return Promise.reject(error);
    }

    // For any other errors, just reject the promise
    return Promise.reject(error);
  }
);

export default api;