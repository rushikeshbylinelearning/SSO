import React, { useState } from 'react';
import {
  Box,
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Tooltip,
  Divider,
  Typography,
  Collapse,
  IconButton,
  Stack,
} from '@mui/material';
import {
  Dashboard as DashboardIcon,
  AdminPanelSettings as AdminIcon,
  Apps as AppsIcon,
  Star as StarIcon,
  Help as HelpIcon,
  Refresh as RefreshIcon,
  ExpandMore as ExpandMoreIcon,
  ChevronLeft as ChevronLeftIcon,
  Menu as MenuIcon,
  Add as AddIcon,
  PersonAdd as PersonAddIcon,
} from '@mui/icons-material';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const miniDrawerWidth = 72;
const expandedDrawerWidth = 256;

const MiniSidebar = ({ apps = [], selectedApp = null, onAppClick = null, isExpanded: propIsExpanded = false, onToggleExpand = null }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [appsExpanded, setAppsExpanded] = useState(false);
  const isExpanded = propIsExpanded;

  const navigation = [
    {
      name: 'Dashboard',
      href: '/dashboard',
      icon: <DashboardIcon />,
      current: location.pathname === '/dashboard',
    },
    ...(user?.role === 'admin' ? [
      {
        name: 'Admin Panel',
        href: '/admin',
        icon: <AdminIcon />,
        current: location.pathname === '/admin',
      },
      {
        name: 'Add Application',
        href: '/admin/add-application',
        icon: <AddIcon />,
        current: location.pathname === '/admin/add-application',
      },
      {
        name: 'Add User',
        href: '/admin/add-user',
        icon: <PersonAddIcon />,
        current: location.pathname === '/admin/add-user',
      },
    ] : []),
  ];

  const handleNavigation = (href) => {
    navigate(href);
  };

  const handleToggleExpand = () => {
    if (onToggleExpand) {
      onToggleExpand(!isExpanded);
    }
  };

  const drawerWidth = isExpanded ? expandedDrawerWidth : miniDrawerWidth;

  return (
    <Drawer
      variant="permanent"
      sx={{
        width: drawerWidth,
        flexShrink: 0,
        zIndex: (theme) => theme.zIndex.drawer,
        '& .MuiDrawer-paper': {
          width: drawerWidth,
          boxSizing: 'border-box',
          backgroundColor: '#191b23',
          color: '#f9fafb',
          transition: 'width 0.3s ease',
          overflowX: 'hidden',
          borderRight: 'none',
          position: 'fixed',
          top: 0,
          left: 0,
          height: '100vh',
        },
      }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', pt: '76px' }}>
        {/* Brand + Toggle */}
        <Box
          sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 76,
            px: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: isExpanded ? 'space-between' : 'center',
            background: 'linear-gradient(160deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0) 100%)',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          {isExpanded && (
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: 'rgba(255,255,255,0.12)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <DashboardIcon sx={{ fontSize: 24 }} />
              </Box>
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 700, letterSpacing: '0.04em' }}>
                  SSO Portal
                </Typography>
                <Typography variant="caption" sx={{ opacity: 0.6 }}>
                  Unified Access
                </Typography>
              </Box>
            </Stack>
          )}
          <IconButton
            onClick={handleToggleExpand}
            sx={{ color: '#f9fafb', ml: isExpanded ? 0 : 0, backgroundColor: 'rgba(255,255,255,0.08)' }}
            size="small"
          >
            {isExpanded ? <ChevronLeftIcon /> : <MenuIcon />}
          </IconButton>
        </Box>

        {/* Main Navigation */}
        <List sx={{ flexGrow: 1, px: 1.5, py: 2 }}>
          {navigation.map((item) => {
            const isActive = item.current;
            return (
              <ListItem key={item.name} disablePadding sx={{ mb: 0.5 }}>
                <Tooltip title={!isExpanded ? item.name : ''} placement="right">
                  <ListItemButton
                    onClick={() => handleNavigation(item.href)}
                    sx={{
                      minHeight: 52,
                      justifyContent: isExpanded ? 'flex-start' : 'center',
                      px: isExpanded ? 2 : 1.5,
                      borderRadius: 14,
                      backgroundColor: isActive ? 'rgba(255,255,255,0.12)' : 'transparent',
                      color: isActive ? '#fff' : 'rgba(249,250,251,0.7)',
                      '&:hover': {
                        backgroundColor: 'rgba(255,255,255,0.08)',
                        color: '#fff',
                      },
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <ListItemIcon
                      sx={{
                        minWidth: isExpanded ? 44 : 0,
                        color: 'inherit',
                        justifyContent: 'center',
                        '& svg': {
                          fontSize: 24,
                        },
                      }}
                    >
                      <Box
                        sx={{
                          width: 42,
                          height: 42,
                          borderRadius: 12,
                          backgroundColor: isActive ? '#cc1f2f' : 'rgba(255,255,255,0.08)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'all 0.2s ease',
                        }}
                      >
                        {item.icon}
                      </Box>
                    </ListItemIcon>
                    {isExpanded && (
                      <ListItemText
                        primary={item.name}
                        primaryTypographyProps={{
                          fontSize: '0.95rem',
                          fontWeight: isActive ? 700 : 500,
                        }}
                      />
                    )}
                  </ListItemButton>
                </Tooltip>
              </ListItem>
            );
          })}

          {/* Applications Section (when app is selected) */}
          {selectedApp && apps.length > 0 && (
            <>
              <Divider sx={{ my: 2, borderColor: 'rgba(255, 255, 255, 0.1)' }} />
              <ListItem disablePadding>
                <ListItemButton
                  onClick={() => setAppsExpanded(!appsExpanded)}
                  sx={{
                    minHeight: 48,
                    justifyContent: isExpanded ? 'flex-start' : 'center',
                    px: isExpanded ? 2 : 1.5,
                    borderRadius: 12,
                    color: 'rgba(249, 250, 251, 0.75)',
                    '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: '#fff',
                    },
                  }}
                >
                  <ListItemIcon
                    sx={{
                      minWidth: isExpanded ? 40 : 0,
                      color: 'inherit',
                      justifyContent: 'center',
                    }}
                  >
                    <AppsIcon />
                  </ListItemIcon>
                  {isExpanded && (
                    <>
                      <ListItemText
                        primary="Applications"
                        primaryTypographyProps={{
                          fontSize: '0.875rem',
                        }}
                      />
                      <ExpandMoreIcon
                        sx={{
                          transform: appsExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                          transition: 'transform 0.2s',
                        }}
                      />
                    </>
                  )}
                </ListItemButton>
              </ListItem>
              {isExpanded && (
                <Collapse in={appsExpanded} timeout="auto" unmountOnExit>
                  <List component="div" disablePadding>
                    {apps.slice(0, 8).map((app) => (
                      <ListItem key={app._id} disablePadding>
                        <ListItemButton
                          onClick={() => onAppClick && onAppClick(app)}
                          sx={{
                            pl: 4,
                            minHeight: 40,
                            borderRadius: 1,
                            color: selectedApp?._id === app._id
                              ? '#cc1f2f'
                              : 'rgba(249, 250, 251, 0.7)',
                            '&:hover': {
                              backgroundColor: 'rgba(255, 255, 255, 0.05)',
                              color: '#fff',
                            },
                          }}
                        >
                          <ListItemText
                            primary={app.name}
                            primaryTypographyProps={{
                              fontSize: '0.8rem',
                            }}
                          />
                        </ListItemButton>
                      </ListItem>
                    ))}
                  </List>
                </Collapse>
              )}
            </>
          )}

          {/* Favorites Section */}
          {isExpanded && (
            <>
              <Divider sx={{ my: 2, borderColor: 'rgba(255, 255, 255, 0.1)' }} />
              <ListItem disablePadding>
                <Tooltip title={!isExpanded ? 'Favorites' : ''} placement="right">
                  <ListItemButton
                    sx={{
                      minHeight: 48,
                      justifyContent: isExpanded ? 'flex-start' : 'center',
                      px: isExpanded ? 2 : 1.5,
                    borderRadius: 12,
                    color: 'rgba(249, 250, 251, 0.75)',
                      '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: '#fff',
                      },
                    }}
                  >
                    <ListItemIcon
                      sx={{
                        minWidth: isExpanded ? 40 : 0,
                        color: 'inherit',
                        justifyContent: 'center',
                      }}
                    >
                      <StarIcon />
                    </ListItemIcon>
                    {isExpanded && (
                      <ListItemText
                        primary="Favorites"
                        primaryTypographyProps={{
                          fontSize: '0.875rem',
                        }}
                      />
                    )}
                  </ListItemButton>
                </Tooltip>
              </ListItem>
            </>
          )}
        </List>

        {/* Bottom Actions */}
        <Box sx={{ p: 1.5, borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
          {isExpanded && (
            <>
              <Tooltip title="Help" placement="right">
                <IconButton
                  sx={{
                    color: 'rgba(249, 250, 251, 0.75)',
                    mb: 1,
                    '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: '#fff',
                    },
                  }}
                >
                  <HelpIcon />
                </IconButton>
              </Tooltip>
              <Tooltip title="Refresh" placement="right">
                <IconButton
                  sx={{
                    color: 'rgba(249, 250, 251, 0.75)',
                    '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: '#fff',
                    },
                  }}
                >
                  <RefreshIcon />
                </IconButton>
              </Tooltip>
            </>
          )}
          {!isExpanded && (
            <>
              <Tooltip title="Help" placement="right">
                <IconButton
                  sx={{
                    color: 'rgba(249, 250, 251, 0.75)',
                    mb: 1,
                    width: '100%',
                    '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: '#fff',
                    },
                  }}
                >
                  <HelpIcon />
                </IconButton>
              </Tooltip>
              <Tooltip title="Refresh" placement="right">
                <IconButton
                  sx={{
                    color: 'rgba(249, 250, 251, 0.75)',
                    width: '100%',
                    '&:hover': {
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      color: '#fff',
                    },
                  }}
                >
                  <RefreshIcon />
                </IconButton>
              </Tooltip>
            </>
          )}
        </Box>
      </Box>
    </Drawer>
  );
};

export default MiniSidebar;

