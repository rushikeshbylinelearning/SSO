import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useImperativeHandle,
  useCallback,
  forwardRef,
} from 'react';
import {
  Box,
  AppBar,
  Toolbar,
  IconButton,
  Typography,
  CircularProgress,
  Tooltip,
  Alert,
  Button,
  Paper,
  Slide,
  Fade,
  Chip,
} from '@mui/material';
import {
  Close as CloseIcon,
  Fullscreen as FullscreenIcon,
  FullscreenExit as FullscreenExitIcon,
  Refresh as RefreshIcon,
  OpenInNew as OpenInNewIcon,
  ArrowBack as ArrowBackIcon,
  Home as HomeIcon,
} from '@mui/icons-material';

const AppIframe = forwardRef(function AppIframe({ 
  app, 
  onClose, 
  onBackToDashboard,
  credentials = null,
  isExpanded = false,
  onToggleExpand,
}, ref) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [iframeSrc, setIframeSrc] = useState(null); // Control when src is set
  const iframeRef = useRef(null);
  const [iframeKey, setIframeKey] = useState(0);
  const requestIdRef = useRef(0);

  const appUrl = app?.ssoUrl || app?.appUrl;

  // Delay iframe src loading to ensure cookies/auth headers are properly set
  useEffect(() => {
    if (app) {
      if (!appUrl) return;
      
      // Reset state
      setLoading(true);
      setError(null);
      setIframeSrc(null); // Clear src first to prevent immediate load
      
      // Delay setting src to ensure auth cookies and headers are ready
      // This prevents X-Frame-Options errors on first load
      const loadTimer = setTimeout(() => {
        console.log(`✅ Loading iframe for ${app.name} with URL: ${appUrl}`);
        setIframeSrc(appUrl);
        setIframeKey(prev => prev + 1);
      }, 500); // 500ms delay to ensure backend headers are set
      
      return () => clearTimeout(loadTimer);
    }
  }, [app, appUrl, app?.name]);

  const handleIframeLoad = () => {
    setLoading(false);
    setError(null);
  };

  const handleIframeError = () => {
    setLoading(false);
    setError('Failed to load application. This may be due to security restrictions or network issues.');
  };

  // Handle X-Frame-Options blocking
  useEffect(() => {
    if (iframeRef.current) {
      const timer = setTimeout(() => {
        try {
          const iframe = iframeRef.current;
          if (iframe && iframe.contentDocument === null) {
            setError('This application cannot be embedded due to security restrictions (X-Frame-Options). Please use the "Open in New Tab" button to access it.');
            setLoading(false);
          }
        } catch (error) {
          console.log('⚠️ Cross-origin access check completed');
        }
      }, 3000);

      return () => clearTimeout(timer);
    }
  }, [app?.appUrl, app?.ssoUrl]);

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setError(null);
    setIframeKey(prev => prev + 1);
  }, []);

  const handleOpenInNewTab = useCallback(() => {
    const url = app.ssoUrl || app.appUrl;
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }, [app]);

  const handleToggleFullscreenInternal = useCallback(() => {
    if (onToggleExpand) {
      onToggleExpand();
    }
  }, [onToggleExpand]);

  useImperativeHandle(ref, () => ({
    refresh: handleRefresh,
    openInNewTab: handleOpenInNewTab,
    toggleFullscreen: handleToggleFullscreenInternal,
    getIframeWindow: () => iframeRef.current?.contentWindow ?? null,
    getIframeElement: () => iframeRef.current,
  }));

  const credentialTimersRef = useRef({ direct: null, messages: [] });

  const clearCredentialTimers = useCallback(() => {
    if (credentialTimersRef.current.direct) {
      clearTimeout(credentialTimersRef.current.direct);
      credentialTimersRef.current.direct = null;
    }
    credentialTimersRef.current.messages.forEach(clearTimeout);
    credentialTimersRef.current.messages = [];
  }, []);

  const getIframeTargetOrigin = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) {
      return '*';
    }

    try {
      const src = iframe.src || appUrl;
      if (!src) {
        return '*';
      }
      const resolvedUrl = new URL(src, window.location.href);
      if (!resolvedUrl.origin || resolvedUrl.origin === 'null') {
        return '*';
      }
      return resolvedUrl.origin;
    } catch (error) {
      console.warn('⚠️ Failed to resolve iframe origin:', error.message);
      return '*';
    }
  }, [appUrl]);

  const sendCredentialsViaMessage = useCallback((attempt = 1) => {
    const iframe = iframeRef.current;
    if (!iframe || !iframe.contentWindow || !credentials) {
      return;
    }

    requestIdRef.current += 1;
    const payload = {
      type: 'SSO_AUTO_FILL_REQUEST',
      credentials: {
        username: credentials.username,
        password: credentials.password,
      },
      appId: app?._id || app?.id,
      requestId: requestIdRef.current,
      attempt,
      timestamp: Date.now(),
    };

    try {
      const targetOrigin = getIframeTargetOrigin();
      iframe.contentWindow.postMessage(payload, targetOrigin);
      console.log('📨 Dispatched credential postMessage to iframe', { targetOrigin, attempt });
    } catch (error) {
      console.error('❌ postMessage failed:', error);
    }
  }, [app, credentials, getIframeTargetOrigin]);

  const fillCredentialsDirectly = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe || !credentials) {
      return false;
    }

    try {
      const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;

      if (!iframeDoc) {
        throw new Error('Iframe document unavailable');
      }

      const usernameField = iframeDoc.querySelector('input[type="email"], input[name="username"], input[name="email"], input[id="username"], input[id="email"]');
      const passwordField = iframeDoc.querySelector('input[type="password"], input[name="password"], input[id="password"]');

      if (usernameField && passwordField) {
        usernameField.value = credentials.username;
        passwordField.value = credentials.password;

        usernameField.dispatchEvent(new Event('input', { bubbles: true }));
        passwordField.dispatchEvent(new Event('input', { bubbles: true }));

        console.log('✅ Credentials auto-filled successfully');
        return true;
      }
    } catch (error) {
      console.log('⚠️ Direct credential injection blocked, attempting postMessage fallback');
    }

    return false;
  }, [credentials]);

  useEffect(() => {
    if (!credentials || !iframeRef.current) {
      return;
    }

    const iframe = iframeRef.current;

    const dispatchCredentials = () => {
      clearCredentialTimers();

      credentialTimersRef.current.direct = setTimeout(() => {
        const success = fillCredentialsDirectly();
        if (!success) {
          sendCredentialsViaMessage(1);
          credentialTimersRef.current.messages = [
            setTimeout(() => sendCredentialsViaMessage(2), 2000),
            setTimeout(() => sendCredentialsViaMessage(3), 5000),
          ];
        }
      }, 150);
    };

    const handleLoad = () => {
      dispatchCredentials();
    };

    iframe.addEventListener('load', handleLoad);

    if (iframe.contentDocument?.readyState === 'complete') {
      dispatchCredentials();
    }

    return () => {
      iframe.removeEventListener('load', handleLoad);
      clearCredentialTimers();
    };
  }, [
    app,
    credentials,
    iframeKey,
    clearCredentialTimers,
    fillCredentialsDirectly,
    sendCredentialsViaMessage,
  ]);

  useEffect(() => {
    const handleMessage = (event) => {
      if (!event?.data || typeof event.data !== 'object') {
        return;
      }

      const { data } = event;

      if (data.type !== 'SSO_AUTO_FILL_RESULT') {
        return;
      }

      if (data.appId && app && data.appId !== app._id && data.appId !== app.id) {
        return;
      }

      if (data.success) {
        console.log('✅ Iframe reported successful credential injection');
      } else {
        console.warn('⚠️ Iframe reported credential injection failure');
      }
    };

    window.addEventListener('message', handleMessage);

    return () => window.removeEventListener('message', handleMessage);
  }, [app]);

  if (!app) return null;

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'background.default',
      }}
    >
      {/* App Header Bar */}
      <AppBar 
        position="relative" 
        sx={{ 
          bgcolor: 'primary.main',
          boxShadow: 2,
        }}
      >
        <Toolbar sx={{ gap: 1 }}>
          {onBackToDashboard && (
            <Tooltip title="Back to Dashboard">
              <IconButton 
                edge="start" 
                color="inherit" 
                onClick={onBackToDashboard}
                sx={{ mr: 1 }}
              >
                <ArrowBackIcon />
              </IconButton>
            </Tooltip>
          )}
          
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1 }}>
            {app.icon && !app.icon.startsWith('http') && (
              <Typography sx={{ fontSize: '1.5rem' }}>
                {app.icon}
              </Typography>
            )}
            <Typography variant="h6" component="div" sx={{ fontWeight: 600 }}>
              {app.name}
            </Typography>
            {app.category && (
              <Chip
                label={app.category}
                size="small"
                sx={{
                  bgcolor: 'rgba(255, 255, 255, 0.2)',
                  color: 'white',
                  height: 24,
                  fontSize: '0.7rem',
                }}
              />
            )}
          </Box>

          <Tooltip title="Refresh Application">
            <IconButton color="inherit" onClick={handleRefresh}>
              <RefreshIcon />
            </IconButton>
          </Tooltip>
          
          {onToggleExpand && (
            <Tooltip title={isExpanded ? "Exit Fullscreen" : "Enter Fullscreen"}>
              <IconButton color="inherit" onClick={onToggleExpand}>
                {isExpanded ? <FullscreenExitIcon /> : <FullscreenIcon />}
              </IconButton>
            </Tooltip>
          )}
          
          <Tooltip title="Open in New Tab">
            <IconButton color="inherit" onClick={handleOpenInNewTab}>
              <OpenInNewIcon />
            </IconButton>
          </Tooltip>

          {onClose && (
            <Tooltip title="Close">
              <IconButton 
                edge="end" 
                color="inherit" 
                onClick={onClose}
              >
                <CloseIcon />
              </IconButton>
            </Tooltip>
          )}
        </Toolbar>
      </AppBar>
      
      {/* Iframe Container */}
      <Box
        sx={{
          flexGrow: 1,
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          backgroundColor: 'background.paper',
        }}
      >
        {loading && (
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: 'background.paper',
              zIndex: 10,
            }}
          >
            <CircularProgress sx={{ mb: 2 }} size={48} />
            <Typography variant="h6" color="text.secondary">
              Loading {app.name}...
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Please wait while we connect to the application
            </Typography>
          </Box>
        )}

        {error && (
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: 'background.paper',
              zIndex: 10,
              p: 3,
            }}
          >
            <Alert 
              severity="warning" 
              sx={{ mb: 2, maxWidth: 600, width: '100%' }}
            >
              {error}
            </Alert>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3, textAlign: 'center' }}>
              This application cannot be embedded due to security restrictions.
            </Typography>
            <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
              <Button
                onClick={handleOpenInNewTab}
                variant="contained"
                color="primary"
                startIcon={<OpenInNewIcon />}
              >
                Open in New Tab
              </Button>
              <Button
                onClick={handleRefresh}
                variant="outlined"
                startIcon={<RefreshIcon />}
              >
                Try Again
              </Button>
              {onBackToDashboard && (
                <Button
                  onClick={onBackToDashboard}
                  variant="outlined"
                  startIcon={<HomeIcon />}
                >
                  Back to Dashboard
                </Button>
              )}
            </Box>
          </Box>
        )}

        {iframeSrc && (
          <iframe
            key={iframeKey}
            ref={iframeRef}
            src={iframeSrc}
            title={app.name}
            onLoad={handleIframeLoad}
            onError={handleIframeError}
            style={{
              width: '100%',
              height: '100%',
              border: 'none',
              display: loading || error ? 'none' : 'block',
              backgroundColor: 'white',
            }}
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-modals allow-top-navigation allow-downloads"
            allow="camera; microphone; geolocation"
          />
        )}
      </Box>
    </Box>
  );
});

export default AppIframe;
