import React, { createContext, useState, useContext, useEffect } from 'react';
import api from '../utils/api';
import ssoSessionManager from '../utils/sso';
import Spinner from '../components/Spinner';

const AuthContext = createContext();

export const useAuth = () => {
  return useContext(AuthContext);
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true); // Add loading state for initial auth check

  useEffect(() => {
    let mounted = true;
    let hasRedirected = false; // Prevent multiple redirects
    
    // CRITICAL SECURITY FIX: Auth bootstrap - treat stored tokens as UNTRUSTED
    // Only ONE validation attempt, clear token on 401, no retries
    const checkLoggedIn = async () => {
      try {
        // First, check for SSO token in URL (from SSO callback/redirect)
        const urlParams = new URLSearchParams(window.location.search);
        const ssoToken = urlParams.get('sso_token');
        const returnUrl = urlParams.get('return_url');
        
        if (ssoToken) {
          console.log('🔑 SSO token found in URL (from redirect), validating...');
          
          // SECURITY: This is ONLY for SSO redirect tokens, not stored access tokens
          // Validate and exchange SSO token for session
          const validation = await ssoSessionManager.validateSSOToken(ssoToken);
          
          if (validation.valid && validation.user) {
            console.log('✅ SSO token validated, user logged in:', validation.user.email);
            
            // SECURITY: DO NOT store the SSO token - it's one-time use
            // The access token is now in httpOnly cookies
            
            // Set user in context
            if (mounted) {
              setUser(validation.user);
            }
            
            // Clean up URL parameters
            const cleanUrl = new URL(window.location);
            cleanUrl.searchParams.delete('sso_token');
            cleanUrl.searchParams.delete('return_url');
            window.history.replaceState({}, document.title, cleanUrl.toString());
            
            // Redirect to return URL or dashboard
            if (returnUrl && !hasRedirected) {
              try {
                const decodedReturnUrl = decodeURIComponent(returnUrl);
                // Validate return URL is safe (same origin)
                if (decodedReturnUrl.startsWith('/') || decodedReturnUrl.startsWith(window.location.origin)) {
                  hasRedirected = true;
                  window.location.href = decodedReturnUrl;
                  return;
                }
              } catch (e) {
                console.warn('Invalid return URL, redirecting to dashboard');
              }
            }
            
            // Default redirect to dashboard
            if (mounted && !hasRedirected) {
              hasRedirected = true;
              window.location.href = '/dashboard';
              return;
            }
          } else {
            console.warn('❌ SSO token validation failed - clearing and redirecting to login');
            // Clear invalid token
            localStorage.removeItem('sso_token');
            // Redirect to login
            if (!hasRedirected && !window.location.pathname.includes('/login')) {
              hasRedirected = true;
              window.location.href = '/login';
              return;
            }
          }
        }
        
        // SECURITY FIX: If no SSO token in URL, check existing session via /auth/me
        // This is the ONLY way to validate stored access tokens
        // DO NOT call /auth/sso-login with stored tokens - that's wrong
        const authStatus = await ssoSessionManager.checkAuthStatus();
        
        if (mounted) {
          if (authStatus.authenticated && authStatus.user) {
            setUser(authStatus.user);
          } else {
            // SECURITY: Token is invalid/expired/revoked - clear it
            // checkAuthStatus already cleared it, but ensure it's gone
            localStorage.removeItem('sso_token');
            localStorage.removeItem('accessToken');
            localStorage.removeItem('token');
            setUser(null);
            
            // SECURITY: If we're not on login page and got 401, redirect ONCE
            if (!hasRedirected && !window.location.pathname.includes('/login')) {
              hasRedirected = true;
              console.warn('🔒 No valid session - redirecting to login');
              window.location.href = '/login';
              return;
            }
          }
        }
      } catch (err) {
        // SECURITY: On ANY error (especially 401), clear tokens and redirect
        if (mounted) {
          // Clear all tokens on error
          localStorage.removeItem('sso_token');
          localStorage.removeItem('accessToken');
          localStorage.removeItem('token');
          setUser(null);
          
          // SECURITY: 401 means token is invalid - redirect to login ONCE
          if (err.response?.status === 401) {
            console.warn('🔒 401 Unauthorized - token invalid/expired/revoked');
            if (!hasRedirected && !window.location.pathname.includes('/login')) {
              hasRedirected = true;
              window.location.href = '/login';
              return;
            }
          } else {
            // Other errors - log but don't redirect (might be network issues)
            console.warn('Auth check failed:', err.response?.data?.message || err.message);
          }
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    checkLoggedIn();
    
    return () => {
      mounted = false;
    };
  }, []);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    
    // SECURITY FIX: Access token is now in httpOnly cookies (set by backend)
    // We may receive token in response for backward compatibility, but prefer cookies
    // DO NOT store access tokens in localStorage - they're in secure cookies
    if (data.token) {
      // Legacy support: Some apps may still expect token in localStorage
      // But backend sets httpOnly cookie which is more secure
      localStorage.setItem('sso_token', data.token);
      console.log('✅ Login successful - token in httpOnly cookie (and localStorage for legacy support)');
    }
    
    setUser(data);
    return data;
  };

  const logout = async () => {
    try {
      // Clear user state first
      setUser(null);
      
      // Clear localStorage token
      localStorage.removeItem('sso_token');
      console.log('🗑️ SSO token cleared from localStorage');
      
      // Call the backend logout endpoint to get logout URLs
      const response = await api.post('/auth/logout');
      
      // If we have logout URLs, create hidden iframes for SLO
      if (response.data.logoutUrls && response.data.logoutUrls.length > 0) {
        // Create hidden iframes for each logout URL
        response.data.logoutUrls.forEach((logoutUrl, index) => {
          const iframe = document.createElement('iframe');
          iframe.src = logoutUrl;
          iframe.style.display = 'none';
          iframe.style.width = '0';
          iframe.style.height = '0';
          iframe.style.border = 'none';
          iframe.style.position = 'absolute';
          iframe.style.left = '-9999px';
          
          // Add timeout to remove iframe after 5 seconds
          setTimeout(() => {
            if (iframe.parentNode) {
              iframe.parentNode.removeChild(iframe);
            }
          }, 5000);
          
          document.body.appendChild(iframe);
        });
        
        // Wait a bit for iframe requests to initiate, then redirect
        setTimeout(() => {
          window.location.href = '/login';
        }, 1000);
      } else {
        // No logout URLs, redirect immediately
        window.location.href = '/login';
      }
    } catch (error) {
      console.error('Logout error:', error);
      // Even if logout fails, clear user state and redirect to login
      setUser(null);
      window.location.href = '/login';
    }
  };

  const value = {
    user,
    setUser,
    login,
    logout,
    loading,
  };

  // Show a spinner while we check for an active session
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};