import React, { useState, useEffect, useRef } from 'react';
import {
  Box,
  Typography,
  Grid,
  TextField,
  MenuItem,
  Button,
  Paper,
  CircularProgress,
  Fade,
  Chip,
  Stack,
} from '@mui/material';
import {
  Apps as AppsIcon,
  CheckCircle as CheckCircleIcon,
  Category as CategoryIcon,
  Search as SearchIcon,
  Clear as ClearIcon,
  Dashboard as DashboardIcon,
} from '@mui/icons-material';
import RedesignedLayout from '../components/layout/RedesignedLayout';
import AppCard from '../components/AppCard';
import SummaryCard from '../components/SummaryCard';
import AppIframe from '../components/AppIframe';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';
import toast from 'react-hot-toast';

const DashboardPage = () => {
  const { user } = useAuth();
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [appStats, setAppStats] = useState({
    totalApps: 0,
    appsWithCredentials: 0
  });
  const [authReady, setAuthReady] = useState(false);
  
  // Iframe state
  const [selectedApp, setSelectedApp] = useState(null);
  const [isIframeExpanded, setIsIframeExpanded] = useState(false);
  const [appCredentials, setAppCredentials] = useState(null);
  const appIframeRef = useRef(null);

  // Validate SSO auth on mount
  useEffect(() => {
    const validateAuth = async () => {
      try {
        await api.get('/auth/me');
        setAuthReady(true);
        console.log('✅ Auth validated successfully');
      } catch (error) {
        console.error('❌ Auth validation failed:', error);
        setAuthReady(false);
      }
    };
    
    validateAuth();
  }, []);

  useEffect(() => {
    const fetchApps = async () => {
      try {
        const { data } = await api.get('/auth/user-apps');
        setApps(data.apps);
        setAppStats({
          totalApps: data.totalApps,
          appsWithCredentials: data.appsWithCredentials
        });
      } catch (error) {
        console.error("Failed to fetch apps", error);
        toast.error('Failed to load applications');
      } finally {
        setLoading(false);
      }
    };

    fetchApps();
  }, []);

  const filteredApps = apps.filter(app => {
    const matchesSearch = app.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         (app.description && app.description.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesCategory = !selectedCategory || app.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const categories = [...new Set(apps.map(app => app.category).filter(Boolean))];

  const handleLaunchApp = async (app) => {
    try {
      console.log(`🚀 Launching app: ${app.name}`);
      
      // CRITICAL: Ensure auth is validated before launching
      if (!authReady) {
        console.log('⏳ Validating auth before launch...');
        toast.loading('Validating authentication...', { id: 'auth-wait' });
        
        try {
          await api.get('/auth/me');
          setAuthReady(true);
          toast.dismiss('auth-wait');
          console.log('✅ Auth validated, proceeding with launch');
        } catch (error) {
          toast.dismiss('auth-wait');
          toast.error('Authentication failed. Please refresh the page.');
          return;
        }
      }
      
      // Small delay to ensure auth state is set before proceeding
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Get SSO URL for the app
      let ssoUrl = null;
      try {
        const response = await api.post('/sso/launch', {
          appId: app._id,
          method: 'sso'
        });
        
        if (response.data.success && response.data.redirectUrl) {
          ssoUrl = response.data.redirectUrl;
          console.log(`✅ SSO URL generated: ${ssoUrl.substring(0, 100)}...`);
        }
      } catch (ssoError) {
        console.warn('SSO launch failed, using direct URL:', ssoError);
      }

      // Check if this is Byline People / attendance portal - use redirect instead of iframe
      const isBylinePeople = app.name?.toLowerCase().includes('byline') || 
                             app.name?.toLowerCase().includes('attendance') ||
                             app.appUrl?.includes('attendance.bylinelms.com') ||
                             ssoUrl?.includes('attendance.bylinelms.com');

      if (isBylinePeople && ssoUrl) {
        // Redirect-based SSO for Byline People
        console.log("🔁 Redirecting to SSO URL:", ssoUrl);
        toast.success(`Redirecting to ${app.name}...`);
        window.location.href = ssoUrl;
        return;
      }

      // Check for credentials for auto-login (only for non-Byline apps)
      let credentials = null;
      if (app.hasCredentials) {
        try {
          const credResponse = await api.post('/auto-login', {
            appId: app._id
          });
          if (credResponse.data.credentials) {
            credentials = credResponse.data.credentials;
          }
        } catch (credError) {
          console.warn('Could not fetch credentials:', credError);
        }
      }

      // Set the app with SSO URL - only after auth is confirmed ready
      const appToLaunch = {
        ...app,
        ssoUrl: ssoUrl || app.appUrl,
      };

      setSelectedApp(appToLaunch);
      setAppCredentials(credentials);
      setIsIframeExpanded(false);
      toast.success(`Opening ${app.name}...`);
    } catch (error) {
      console.error('❌ Launch error:', error);
      toast.error(`Failed to launch ${app.name}`);
    }
  };

  const handleBackToDashboard = () => {
    setSelectedApp(null);
    setAppCredentials(null);
    setIsIframeExpanded(false);
  };

  const handleToggleExpand = () => {
    setIsIframeExpanded(!isIframeExpanded);
  };

  const handleAppRefresh = () => {
    appIframeRef.current?.refresh();
  };

  const handleAppOpenInNewTab = () => {
    appIframeRef.current?.openInNewTab();
  };

  const handleAppToggleFullscreen = () => {
    if (appIframeRef.current?.toggleFullscreen) {
      appIframeRef.current.toggleFullscreen();
    } else {
      handleToggleExpand();
    }
  };

  // If an app is selected, show iframe view
  if (selectedApp) {
    return (
      <RedesignedLayout
        apps={apps}
        selectedApp={selectedApp}
        onAppClick={handleLaunchApp}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        onBackFromApp={handleBackToDashboard}
        onAppRefresh={handleAppRefresh}
        onAppOpenNewTab={handleAppOpenInNewTab}
        onToggleAppFullscreen={handleAppToggleFullscreen}
        isAppFullscreen={isIframeExpanded}
      >
        {() => (
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              display: 'flex',
              flexDirection: 'column',
              height: 'calc(100vh - 76px)', // Full viewport minus header (76px)
              width: '100%',
              margin: 0,
              padding: 0,
              overflow: 'hidden',
            }}
          >
            <AppIframe
              ref={appIframeRef}
              app={selectedApp}
              onBackToDashboard={handleBackToDashboard}
              credentials={appCredentials}
              isExpanded={isIframeExpanded}
              onToggleExpand={handleToggleExpand}
            />
          </Box>
        )}
      </RedesignedLayout>
    );
  }

  return (
    <RedesignedLayout
      apps={apps}
      selectedApp={selectedApp}
      onAppClick={handleLaunchApp}
      searchTerm={searchTerm}
      onSearchChange={setSearchTerm}
      onBackFromApp={handleBackToDashboard}
    >
      <Stack spacing={4}>
        {/* Title Section - Similar to reference */}
        <Box>
          <Typography variant="h3" sx={{ fontWeight: 700, mb: 1 }}>
            SSO Portal
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ fontSize: '1rem' }}>
            Launch your connected applications instantly. Auto-login enabled apps are highlighted.
          </Typography>
        </Box>

        {/* Stats Cards */}
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard title="Total Applications" value={appStats.totalApps} icon="apps" />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard title="Auto Login Enabled" value={appStats.appsWithCredentials} icon="lock" />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard title="Active Categories" value={categories.length} icon="folder" />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard title="Pending Approvals" value={filteredApps.filter((app) => !app.isActive).length} icon="lock" />
          </Grid>
        </Grid>

        {/* Filter Section - Simplified */}
        {(searchTerm || selectedCategory) && (
          <Paper
            sx={{
              p: 2.5,
              borderRadius: 3,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 2,
              bgcolor: 'background.paper',
            }}
          >
            <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
              {selectedCategory && (
                <Chip 
                  label={`Category: ${selectedCategory}`} 
                  onDelete={() => setSelectedCategory('')}
                  sx={{ fontWeight: 600 }}
                />
              )}
              {searchTerm && (
                <Chip 
                  label={`Search: ${searchTerm}`} 
                  onDelete={() => setSearchTerm('')}
                  sx={{ fontWeight: 600 }}
                />
              )}
              <Typography variant="body2" color="text.secondary">
                {filteredApps.length} result{filteredApps.length !== 1 ? 's' : ''}
              </Typography>
            </Stack>
            <Button
              variant="outlined"
              size="small"
              startIcon={<ClearIcon />}
              onClick={() => {
                setSearchTerm('');
                setSelectedCategory('');
              }}
              sx={{ borderRadius: 2 }}
            >
              Clear filters
            </Button>
          </Paper>
        )}

        {/* Category Filter - Simplified */}
        {categories.length > 0 && (
          <Box>
            <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mb: 3 }}>
              <Chip 
                label="All" 
                onClick={() => setSelectedCategory('')}
                color={!selectedCategory ? 'primary' : 'default'} 
                sx={{ fontWeight: 600, borderRadius: 2 }}
              />
              {categories.map((category) => (
                <Chip
                  key={category}
                  label={category.charAt(0).toUpperCase() + category.slice(1)}
                  onClick={() => setSelectedCategory(category)}
                  color={selectedCategory === category ? 'primary' : 'default'}
                  variant={selectedCategory === category ? 'filled' : 'outlined'}
                  sx={{ fontWeight: 600, borderRadius: 2 }}
                />
              ))}
            </Stack>
          </Box>
        )}

        {/* Applications Grid - Similar to reference style */}
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', py: 10 }}>
            <CircularProgress size={60} />
          </Box>
        ) : filteredApps.length > 0 ? (
          <Grid container spacing={3}>
            {filteredApps.map((app, index) => (
              <Grid size={{ xs: 12, sm: 6, md: 4, lg: 3 }} key={app._id}>
                <Fade
                  in={!loading}
                  timeout={250 + index * 60}
                  mountOnEnter
                  unmountOnExit
                >
                  <Box>
                    <AppCard app={app} onLaunch={handleLaunchApp} />
                  </Box>
                </Fade>
              </Grid>
            ))}
          </Grid>
        ) : (
          <Paper 
            sx={{ 
              py: 10, 
              textAlign: 'center', 
              borderRadius: 3,
              bgcolor: 'background.paper',
            }}
          >
            <Typography variant="h6" sx={{ mb: 1, fontWeight: 600 }}>
              {searchTerm || selectedCategory ? 'No applications match your filters' : 'No applications available yet'}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              {searchTerm || selectedCategory
                ? 'Try adjusting your filters or search for another application.'
                : 'Contact your administrator to request access to applications.'}
            </Typography>
            {(searchTerm || selectedCategory) && (
              <Button
                variant="contained"
                startIcon={<ClearIcon />}
                onClick={() => {
                  setSearchTerm('');
                  setSelectedCategory('');
                }}
                sx={{ borderRadius: 2 }}
              >
                Reset filters
              </Button>
            )}
          </Paper>
        )}
      </Stack>
    </RedesignedLayout>
  );
};

export default DashboardPage;
