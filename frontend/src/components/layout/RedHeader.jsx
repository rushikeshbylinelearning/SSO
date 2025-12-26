import React, { useState } from 'react';
import {
  AppBar,
  Toolbar,
  Box,
  TextField,
  InputAdornment,
  IconButton,
  Avatar,
  Tooltip,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Divider,
  Typography,
  Chip,
  Stack,
  Button,
} from '@mui/material';
import {
  Search as SearchIcon,
  Apps as AppsIcon,
  AccountCircle as AccountCircleIcon,
  Settings as SettingsIcon,
  Logout as LogoutIcon,
  Home as HomeIcon,
} from '@mui/icons-material';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';

const RedHeader = ({
  searchTerm = '',
  onSearchChange = null,
  sidebarWidth = 64,
  selectedApp = null,
  onBackFromApp = null,
  onAppRefresh = null,
  onAppOpenNewTab = null,
  onToggleAppFullscreen = null,
  isAppFullscreen = false,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [anchorEl, setAnchorEl] = useState(null);

  const handleProfileMenuOpen = (event) => {
    setAnchorEl(event.currentTarget);
  };

  const handleProfileMenuClose = () => {
    setAnchorEl(null);
  };

  const handleLogout = async () => {
    handleProfileMenuClose();
    await logout();
    navigate('/login');
  };

  const renderContext = () => {
    if (selectedApp && onBackFromApp) {
      return (
        <Stack direction="row" spacing={2} alignItems="center" sx={{ minWidth: 260 }}>
          <Button
            onClick={onBackFromApp}
            startIcon={<HomeIcon fontSize="small" />}
            variant="contained"
            color="secondary"
            sx={{
              borderRadius: 999,
              px: 3,
              fontWeight: 600,
              boxShadow: 'none',
              textTransform: 'none',
              '&:hover': {
                boxShadow: 'none',
              },
            }}
          >
            Dashboard
          </Button>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              {selectedApp.name}
            </Typography>
            {selectedApp.category && (
              <Chip
                label={selectedApp.category}
                size="small"
                sx={{
                  backgroundColor: 'rgba(255,255,255,0.18)',
                  color: 'white',
                  fontWeight: 600,
                }}
              />
            )}
          </Stack>
        </Stack>
      );
    }

    return (
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 220 }}>
        <Box
          sx={{
            width: 48,
            height: 48,
            borderRadius: 14,
            backgroundColor: 'rgba(255,255,255,0.18)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <AppsIcon />
        </Box>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            SSO Portal
          </Typography>
          <Typography variant="caption" sx={{ opacity: 0.75 }}>
            Centralized application access
          </Typography>
        </Box>
      </Stack>
    );
  };

  return (
    <AppBar
      position="fixed"
      sx={{
        background: 'linear-gradient(120deg, #cc1f2f 0%, #a11228 100%)',
        color: 'white',
        boxShadow: '0px 16px 45px rgba(204, 31, 47, 0.24)',
        zIndex: (theme) => theme.zIndex.drawer + 1,
        left: `${sidebarWidth}px`,
        width: `calc(100% - ${sidebarWidth}px)`,
        transition: 'left 0.3s ease, width 0.3s ease',
      }}
    >
      <Toolbar 
        sx={{ 
          pl: 2,
          pr: 4,
          minHeight: 76,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 3,
        }}
      >
        {/* Left Section */}
        <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, ml: 0 }}>
          {renderContext()}
        </Box>

        {/* Center Section - Search Bar */}
        <Box 
          sx={{ 
            flex: 1,
            display: 'flex',
            justifyContent: 'center',
            maxWidth: selectedApp ? 500 : 600,
            mx: 'auto',
          }}
        >
          <TextField
            fullWidth
            placeholder="Search applications, teams or people"
            value={searchTerm}
            onChange={(e) => onSearchChange && onSearchChange(e.target.value)}
            size="small"
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ color: 'rgba(255, 255, 255, 0.68)' }} />
                </InputAdornment>
              ),
            }}
            sx={{
              '& .MuiOutlinedInput-root': {
                backgroundColor: 'rgba(255, 255, 255, 0.18)',
                color: 'white',
                borderRadius: 999,
                fontWeight: 500,
                '& fieldset': {
                  borderColor: 'transparent',
                },
                '&:hover fieldset': {
                  borderColor: 'rgba(255, 255, 255, 0.4)',
                },
                '&.Mui-focused fieldset': {
                  borderColor: 'white',
                },
                '& input::placeholder': {
                  color: 'rgba(255, 255, 255, 0.72)',
                  opacity: 1,
                },
              },
            }}
          />
        </Box>

        {/* Right Section - User Avatar */}
        <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <Tooltip title="Account">
            <IconButton
              onClick={handleProfileMenuOpen}
              sx={{ p: 0 }}
            >
              <Avatar
                sx={{
                  width: 40,
                  height: 40,
                  bgcolor: 'rgba(255, 255, 255, 0.2)',
                  color: 'white',
                  fontWeight: 'bold',
                  fontSize: '0.95rem',
                }}
              >
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </Avatar>
            </IconButton>
          </Tooltip>
        </Box>

        <Menu
          anchorEl={anchorEl}
          open={Boolean(anchorEl)}
          onClose={handleProfileMenuClose}
          PaperProps={{
            sx: {
              mt: 1.5,
              minWidth: 240,
              boxShadow: '0px 20px 48px rgba(15, 23, 42, 0.15)',
              borderRadius: 3,
              px: 1,
            },
          }}
          transformOrigin={{ horizontal: 'right', vertical: 'top' }}
          anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
        >
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {user?.name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {user?.email}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ textTransform: 'capitalize' }}>
              {user?.role}
            </Typography>
          </Box>
          <Divider />
          <MenuItem onClick={handleProfileMenuClose}>
            <ListItemIcon>
              <AccountCircleIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Profile</ListItemText>
          </MenuItem>
          <MenuItem onClick={handleProfileMenuClose}>
            <ListItemIcon>
              <SettingsIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Settings</ListItemText>
          </MenuItem>
          <Divider sx={{ my: 1 }} />
          <MenuItem onClick={handleLogout}>
            <ListItemIcon>
              <LogoutIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Logout</ListItemText>
          </MenuItem>
        </Menu>
      </Toolbar>
    </AppBar>
  );
};

export default RedHeader;
