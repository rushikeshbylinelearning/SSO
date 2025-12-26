import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  TextField,
  Button,
  Typography,
  Stack,
  Paper,
  CircularProgress,
} from '@mui/material';
import {
  Lock as LockIcon,
  Security as SecurityIcon,
  GridViewRounded as GridViewRoundedIcon,
} from '@mui/icons-material';
import { useAuth } from '../context/AuthContext';
import ssoSessionManager from '../utils/sso';
import toast from 'react-hot-toast';

const LoginPage = () => {
  const [email, setEmail] = useState('admin@company.com');
  const [password, setPassword] = useState('admin123');
  const [loading, setLoading] = useState(false);
  const [checkingSSO, setCheckingSSO] = useState(true);
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // SECURITY FIX: Check for SSO token on mount - ONLY from URL, not stored tokens
  // Stored tokens are validated by AuthContext via /auth/me, not here
  useEffect(() => {
    const checkSSOToken = async () => {
      // Check if user is already logged in (from AuthContext)
      if (user) {
        console.log('✅ User already authenticated, redirecting to dashboard');
        navigate('/dashboard', { replace: true });
        return;
      }

      // SECURITY: Only check for SSO token in URL (from redirect), not stored tokens
      // Stored tokens are UNTRUSTED and validated by AuthContext via /auth/me
      const ssoToken = searchParams.get('sso_token');
      const returnUrl = searchParams.get('return_url');
      
      if (ssoToken) {
        console.log('🔑 SSO token found in URL (from redirect), validating...');
        setCheckingSSO(true);
        
        try {
          // SECURITY: This validates SSO redirect tokens only
          const validation = await ssoSessionManager.validateSSOToken(ssoToken);
          
          if (validation.valid && validation.user) {
            console.log('✅ SSO token validated, redirecting to dashboard');
            
            // SECURITY: DO NOT store SSO token - it's one-time use
            // Access token is now in httpOnly cookies
            
            // Clean up URL
            const cleanUrl = new URL(window.location);
            cleanUrl.searchParams.delete('sso_token');
            cleanUrl.searchParams.delete('return_url');
            window.history.replaceState({}, document.title, cleanUrl.toString());
            
            // Redirect to return URL or dashboard
            if (returnUrl) {
              try {
                const decodedReturnUrl = decodeURIComponent(returnUrl);
                if (decodedReturnUrl.startsWith('/') || decodedReturnUrl.startsWith(window.location.origin)) {
                  window.location.href = decodedReturnUrl;
                  return;
                }
              } catch (e) {
                console.warn('Invalid return URL, redirecting to dashboard');
              }
            }
            
            navigate('/dashboard', { replace: true });
            return;
          } else {
            console.warn('❌ SSO token validation failed');
            localStorage.removeItem('sso_token');
            toast.error('Invalid or expired SSO token');
          }
        } catch (error) {
          console.error('SSO token validation error:', error);
          localStorage.removeItem('sso_token');
          toast.error('Failed to validate SSO token');
        } finally {
          setCheckingSSO(false);
        }
      } else {
        // SECURITY FIX: DO NOT validate stored tokens here
        // AuthContext handles stored token validation via /auth/me
        // If we reach here, user is not authenticated - show login form
        setCheckingSSO(false);
      }
    };

    checkSSOToken();
  }, [user, navigate, searchParams]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(email, password);
      toast.success('Logged in successfully!');
      navigate('/dashboard');
    } catch (error) {
      const errorMessage = error.response?.data?.message || 'Login failed. Please try again.';
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  // Show loading spinner while checking SSO token
  if (checkingSSO) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'background.default',
        }}
      >
        <Stack spacing={2} alignItems="center">
          <CircularProgress size={48} />
          <Typography variant="body1" color="text.secondary">
            Validating SSO token...
          </Typography>
        </Stack>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        backgroundColor: 'background.default',
      }}
    >
      {/* Hero Section */}
      <Box
        sx={{
          flexBasis: { xs: '100%', lg: '45%' },
          display: { xs: 'none', lg: 'flex' },
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(140deg, #cc1f2f 0%, #a8192d 55%, #701024 100%)',
          color: 'common.white',
          p: { lg: 8 },
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ position: 'absolute', inset: 0, opacity: 0.08, background: 'url(https://www.transparenttextures.com/patterns/cubes.png)' }} />
        <Box sx={{ position: 'relative', zIndex: 1 }}>
          <Stack direction="row" spacing={2} alignItems="center">
            <Box
              sx={{
                width: 56,
                height: 56,
                borderRadius: 14,
                backgroundColor: 'rgba(255,255,255,0.18)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <GridViewRoundedIcon sx={{ fontSize: 28 }} />
            </Box>
            <Box>
              <Typography variant="h4" sx={{ fontWeight: 700 }}>
                SSO Portal
              </Typography>
              <Typography variant="subtitle1" sx={{ opacity: 0.8 }}>
                Unified access for modern teams
              </Typography>
            </Box>
          </Stack>

          <Box sx={{ mt: 10 }}>
            <Typography variant="h2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
              Sign in to your workspace
            </Typography>
            <Typography variant="body1" sx={{ mt: 3, maxWidth: 420, opacity: 0.9 }}>
              Launch every business-critical application from a single, secure hub with real-time insights and controls.
            </Typography>
          </Box>

          <Stack direction="row" spacing={3} sx={{ mt: 8 }}>
            <Stack spacing={1}>
              <Typography variant="h3" sx={{ fontWeight: 700 }}>
                120+
              </Typography>
              <Typography variant="subtitle2" sx={{ opacity: 0.8 }}>
                Enterprise apps
              </Typography>
            </Stack>
            <Stack spacing={1}>
              <Typography variant="h3" sx={{ fontWeight: 700 }}>
                45k
              </Typography>
              <Typography variant="subtitle2" sx={{ opacity: 0.8 }}>
                Daily users
              </Typography>
            </Stack>
            <Stack spacing={1}>
              <Typography variant="h3" sx={{ fontWeight: 700 }}>
                99.9%
              </Typography>
              <Typography variant="subtitle2" sx={{ opacity: 0.8 }}>
                System uptime
              </Typography>
            </Stack>
          </Stack>
        </Box>
        <Box sx={{ position: 'relative', zIndex: 1, opacity: 0.9 }}>
          <Stack spacing={1} direction="row" alignItems="center">
            <SecurityIcon />
            <Typography variant="subtitle2">ISO27001 compliant infrastructure</Typography>
          </Stack>
        </Box>
      </Box>

      {/* Auth card */}
      <Box
        sx={{
          flexGrow: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          p: { xs: 4, md: 6, lg: 10 },
        }}
      >
        <Paper
          elevation={0}
          sx={{
            width: '100%',
            maxWidth: 440,
            p: { xs: 4, md: 5 },
            borderRadius: 4,
            boxShadow: '0px 22px 45px rgba(15, 23, 42, 0.08)',
          }}
        >
          <Stack spacing={1.5} alignItems="flex-start">
            <Box
              sx={{
                width: 56,
                height: 56,
                borderRadius: 14,
                backgroundColor: 'primary.main',
                color: 'primary.contrastText',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <LockIcon />
            </Box>
            <Typography variant="h4" sx={{ fontWeight: 700 }}>
              Welcome back
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Use your corporate credentials to sign in and launch applications instantly.
            </Typography>
          </Stack>

          <Box component="form" onSubmit={handleSubmit} sx={{ mt: 4 }}>
            <Stack spacing={3}>
              <TextField
                label="Work Email"
                name="email"
                autoComplete="email"
                fullWidth
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <TextField
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
                fullWidth
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="body2" color="text.secondary">
                  Forgot password?
                </Typography>
                <Typography variant="body2" color="primary.main" sx={{ fontWeight: 600 }}>
                  Contact admin
                </Typography>
              </Stack>
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={loading}
                sx={{ py: 1.6, fontSize: '1.05rem' }}
              >
                {loading ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <CircularProgress size={20} color="inherit" />
                    <span>Signing in...</span>
                  </Box>
                ) : (
                  'Sign in securely'
                )}
              </Button>
            </Stack>
          </Box>

          <Stack spacing={2} sx={{ mt: 5 }}>
            <Typography variant="overline" color="text.secondary">
              Trusted by high-performing teams
            </Typography>
            <Stack direction="row" spacing={2} alignItems="center">
              {["Hubspot", "Notion", "Asana"].map((brand) => (
                <Box
                  key={brand}
                  sx={{
                    px: 2,
                    py: 1,
                    borderRadius: 3,
                    border: '1px solid #e7e9f1',
                    color: 'text.secondary',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                  }}
                >
                  {brand}
                </Box>
              ))}
            </Stack>
          </Stack>
        </Paper>
      </Box>
    </Box>
  );
};

export default LoginPage;