// SSO Session Management Utilities
import api from './api';

class SSOSessionManager {
  constructor() {
    this.ssoPortalUrl = import.meta.env.VITE_SSO_PORTAL_URL || 'https://sso.bylinelms.com';
    this.apiUrl = import.meta.env.VITE_API_URL || '/api';
  }

  // Check if user is authenticated via SSO
  // SECURITY: This is the ONLY way to validate stored access tokens
  // Returns { authenticated: boolean, user: object | null }
  async checkAuthStatus() {
    try {
      const response = await api.get('/auth/me');
      return { authenticated: true, user: response.data };
    } catch (error) {
      // SECURITY: 401 means token is invalid/expired/revoked - clear it immediately
      if (error.response?.status === 401) {
        console.warn('🔒 401 from /auth/me - token invalid, clearing storage');
        // Clear all tokens on 401
        localStorage.removeItem('sso_token');
        localStorage.removeItem('accessToken');
        localStorage.removeItem('token');
        return { authenticated: false, user: null };
      }
      // Other errors should be logged but don't clear tokens (might be network issues)
      console.warn('Auth check failed:', error.response?.data?.message || error.message);
      return { authenticated: false, user: null };
    }
  }

  // Redirect to SSO login with return URL
  redirectToSSOLogin(returnUrl = null) {
    const currentUrl = returnUrl || window.location.href;
    const encodedReturnUrl = encodeURIComponent(currentUrl);
    const ssoLoginUrl = `/login?return_url=${encodedReturnUrl}`;
    
    window.location.href = ssoLoginUrl;
  }

  // Handle SSO callback (when redirected back from SSO)
  handleSSOCallback() {
    const urlParams = new URLSearchParams(window.location.search);
    const ssoToken = urlParams.get('sso_token');
    const returnUrl = urlParams.get('return_url');

    if (ssoToken) {
      // Store token in localStorage for the session
      localStorage.setItem('sso_token', ssoToken);
      
      // Clean up URL parameters
      const cleanUrl = new URL(window.location);
      cleanUrl.searchParams.delete('sso_token');
      cleanUrl.searchParams.delete('return_url');
      
      // Redirect to clean URL or return URL
      const finalUrl = returnUrl || cleanUrl.toString();
      window.history.replaceState({}, document.title, cleanUrl.toString());
      
      return { hasToken: true, returnUrl: finalUrl };
    }

    return { hasToken: false, returnUrl: null };
  }

  // Get stored SSO token
  getSSOToken() {
    return localStorage.getItem('sso_token');
  }

  // Clear SSO session
  clearSSOSession() {
    localStorage.removeItem('sso_token');
    
    // Also clear any other session data
    localStorage.removeItem('user_data');
    localStorage.removeItem('app_preferences');
  }

  // Logout from SSO
  async logoutFromSSO() {
    try {
      // Clear local session
      this.clearSSOSession();
      
      // Call logout endpoint
      await api.post('/auth/logout');
      
      // Redirect to frontend login page (not backend)
      window.location.href = '/login';
    } catch (error) {
      console.error('Logout error:', error);
      // Even if logout fails, redirect to frontend login page
      window.location.href = '/login';
    }
  }

  // SECURITY FIX: validateSSOToken should ONLY be used for SSO redirect tokens (from URL)
  // DO NOT use this with access tokens - access tokens are validated via /auth/me
  // This endpoint is for SSO callback flows where we receive a one-time SSO token
  async validateSSOToken(token) {
    // SECURITY: Only accept SSO tokens from redirect flows, not stored access tokens
    // Access tokens should be validated via /auth/me endpoint
    try {
      // Exchange SSO token (from redirect) for JWT session
      // This is ONLY for SSO callback flows, not for stored token validation
      const loginResponse = await api.post('/auth/sso-login', { 
        sso_token: token,
        token: token // Support both parameter names for compatibility
      });
      
      if (loginResponse.data.user) {
        // SSO login successful, JWT cookies are now set
        // DO NOT store the SSO token - it's a one-time use token
        // The access token is now in cookies (httpOnly)
        return { valid: true, user: loginResponse.data.user };
      } else {
        return { valid: false, user: null };
      }
    } catch (error) {
      console.error('[SSO] SSO token validation failed:', error);
      
      // Clear invalid token from localStorage
      localStorage.removeItem('sso_token');
      
      return { valid: false, user: null };
    }
  }

  // SECURITY FIX: Removed isSessionValid() - it was incorrectly using validateSSOToken
  // Use checkAuthStatus() instead which calls /auth/me (correct endpoint for access tokens)

  // SECURITY FIX: Removed refreshSessionIfNeeded() - no refresh token mechanism
  // When token expires, user must log in again
}

// Create singleton instance
const ssoSessionManager = new SSOSessionManager();

export default ssoSessionManager;
