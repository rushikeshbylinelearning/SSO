import React from 'react';
import { Box, Typography, Paper } from '@mui/material';
import {
  Apps as AppsIcon,
  Lock as LockIcon,
  Folder as FolderIcon,
} from '@mui/icons-material';

const accentStyles = {
  apps: {
    bg: 'linear-gradient(135deg, rgba(204,31,47,0.16), rgba(204,31,47,0.04))',
    color: '#cc1f2f',
  },
  lock: {
    bg: 'linear-gradient(135deg, rgba(34,197,94,0.16), rgba(34,197,94,0.04))',
    color: '#15803d',
  },
  folder: {
    bg: 'linear-gradient(135deg, rgba(59,130,246,0.16), rgba(59,130,246,0.04))',
    color: '#1d4ed8',
  },
  default: {
    bg: 'linear-gradient(135deg, rgba(204,31,47,0.16), rgba(204,31,47,0.04))',
    color: '#cc1f2f',
  },
};

const SummaryCard = ({ title, value, icon = 'apps' }) => {
  const getIcon = () => {
    switch (icon) {
      case 'apps':
        return <AppsIcon />;
      case 'lock':
        return <LockIcon />;
      case 'folder':
        return <FolderIcon />;
      default:
        return <AppsIcon />;
    }
  };

  const accent = accentStyles[icon] || accentStyles.default;

  return (
    <Paper
      elevation={0}
      sx={{
        height: '100%',
        borderRadius: 4,
        px: 3.5,
        py: 3,
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        background: '#ffffff',
        position: 'relative',
        overflow: 'hidden',
        '&::after': {
          content: '""',
          position: 'absolute',
          inset: 0,
          borderRadius: 4,
          border: '1px solid rgba(231,233,241,0.9)',
          pointerEvents: 'none',
        },
      }}
    >
      <Box
        sx={{
          width: 56,
          height: 56,
          borderRadius: 18,
          background: accent.bg,
          color: accent.color,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 28,
        }}
      >
        {getIcon()}
      </Box>

      <Box>
        <Typography
          variant="h3"
          sx={{
            fontWeight: 700,
            fontSize: '2.4rem',
            color: 'text.primary',
            lineHeight: 1.1,
          }}
        >
          {value}
        </Typography>
        <Typography
          variant="subtitle2"
          sx={{ color: 'text.secondary', mt: 0.6 }}
        >
          {title}
        </Typography>
      </Box>
    </Paper>
  );
};

export default SummaryCard;

