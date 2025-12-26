import React, { useState } from 'react';
import {
  Card,
  CardContent,
  CardMedia,
  Typography,
  Box,
  Button,
  Chip,
  Avatar,
  CircularProgress,
  Tooltip,
  alpha,
} from '@mui/material';
import {
  PlayArrow as PlayArrowIcon,
  Apps as AppsIcon,
} from '@mui/icons-material';

const AppCard = ({ app, onLaunch }) => {
  const [isLoading, setIsLoading] = useState(false);

  const handleLaunch = async (e) => {
    e.stopPropagation();
    if (onLaunch) {
      setIsLoading(true);
      try {
        await onLaunch(app);
      } finally {
        setIsLoading(false);
      }
    }
  };

  // Get app icon - prioritize icon URL, then emoji, then fallback to initial
  const getAppIcon = () => {
    if (app.icon && app.icon.startsWith('http')) {
      return (
        <Box
          component="img"
          src={app.icon}
          alt={app.name}
          sx={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
        />
      );
    }
    if (app.icon) {
      return (
        <Typography sx={{ fontSize: '3rem' }}>
          {app.icon}
        </Typography>
      );
    }
    return (
      <Typography sx={{ fontSize: '2.5rem', fontWeight: 'bold' }}>
        {app.name?.charAt(0).toUpperCase() || 'A'}
      </Typography>
    );
  };

  // Get gradient colors based on app category or default
  const getGradientColors = () => {
    const colors = {
      hr: ['#667eea', '#764ba2'],
      finance: ['#f093fb', '#f5576c'],
      operations: ['#4facfe', '#00f2fe'],
      it: ['#43e97b', '#38f9d7'],
      default: ['#d32f2f', '#b71c1c'],
    };
    const category = app.category?.toLowerCase() || 'default';
    const [color1, color2] = colors[category] || colors.default;
    return `linear-gradient(135deg, ${color1} 0%, ${color2} 100%)`;
  };

  return (
    <Card
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        cursor: 'pointer',
        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
        position: 'relative',
        overflow: 'hidden',
        '&:hover': {
          transform: 'translateY(-8px)',
          boxShadow: (theme) =>
            `0 12px 24px ${alpha(theme.palette.primary.main, 0.3)}`,
        },
        '&::before': {
          content: '""',
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: getGradientColors(),
          opacity: 0,
          transition: 'opacity 0.3s ease',
          zIndex: 0,
        },
        '&:hover::before': {
          opacity: 0.05,
        },
      }}
    >
      <CardMedia
        component="div"
        sx={{
          height: 160,
          background: getGradientColors(),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'white',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            top: -50,
            right: -50,
            width: 150,
            height: 150,
            borderRadius: '50%',
            background: 'rgba(255, 255, 255, 0.1)',
          }}
        />
        <Box
          sx={{
            position: 'absolute',
            bottom: -30,
            left: -30,
            width: 100,
            height: 100,
            borderRadius: '50%',
            background: 'rgba(255, 255, 255, 0.08)',
          }}
        />
        <Box
          sx={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {getAppIcon()}
        </Box>
        {app.isActive === false && (
          <Box
            sx={{
              position: 'absolute',
              top: 8,
              right: 8,
              bgcolor: 'error.main',
              color: 'white',
              px: 1,
              py: 0.5,
              borderRadius: 1,
              fontSize: '0.75rem',
              fontWeight: 600,
            }}
          >
            Inactive
          </Box>
        )}
      </CardMedia>

      <CardContent sx={{ flexGrow: 1, p: 2.5, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ mb: 1.5 }}>
          <Typography
            variant="h6"
            component="h3"
            sx={{
              fontWeight: 600,
              color: 'text.primary',
              mb: 0.5,
              display: '-webkit-box',
              WebkitLineClamp: 1,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {app.name}
          </Typography>

          {app.description && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{
                mb: 1.5,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                minHeight: '2.5em',
              }}
            >
              {app.description}
            </Typography>
          )}
        </Box>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
          {app.category && (
            <Chip
              label={app.category}
              size="small"
              variant="outlined"
              sx={{
                fontSize: '0.7rem',
                height: 24,
              }}
            />
          )}
          {app.hasCredentials && (
            <Chip
              label="Auto-login"
              size="small"
              color="success"
              sx={{
                fontSize: '0.7rem',
                height: 24,
              }}
            />
          )}
        </Box>

        <Button
          variant="contained"
          color="primary"
          fullWidth
          startIcon={
            isLoading ? (
              <CircularProgress size={16} color="inherit" />
            ) : (
              <PlayArrowIcon />
            )
          }
          onClick={handleLaunch}
          disabled={isLoading || !app.isActive}
          sx={{
            mt: 'auto',
            py: 1.25,
            fontWeight: 600,
            textTransform: 'none',
            borderRadius: 2,
            boxShadow: 2,
            '&:hover': {
              boxShadow: 4,
              transform: 'translateY(-2px)',
            },
            transition: 'all 0.2s ease',
          }}
        >
          {isLoading ? 'Launching...' : 'Launch App'}
        </Button>
      </CardContent>
    </Card>
  );
};

export default AppCard;
