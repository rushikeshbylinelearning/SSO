import React, { useState } from 'react';
import { Box } from '@mui/material';
import MiniSidebar from './MiniSidebar';
import RedHeader from './RedHeader';

const miniDrawerWidth = 72;
const expandedDrawerWidth = 256;

const RedesignedLayout = ({ 
  children, 
  apps = [], 
  selectedApp = null, 
  onAppClick = null,
  searchTerm = '',
  onSearchChange = null,
  onBackFromApp = null,
  onAppRefresh = null,
  onAppOpenNewTab = null,
  onToggleAppFullscreen = null,
  isAppFullscreen = false,
}) => {
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const currentSidebarWidth = sidebarExpanded ? expandedDrawerWidth : miniDrawerWidth;
  const effectiveSidebarWidth = currentSidebarWidth;
  const appFrameOffset = selectedApp ? (sidebarExpanded ? 40 : 44) : 0;
  const appFrameOffsetPx = `${appFrameOffset}px`;
  const appFrameWidthCalc = `calc(100% + ${appFrameOffset}px)`;

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: '#f5f5f5' }}>
      <MiniSidebar 
        apps={apps}
        selectedApp={selectedApp}
        onAppClick={onAppClick}
        isExpanded={sidebarExpanded}
        onToggleExpand={setSidebarExpanded}
      />
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          ml: `${effectiveSidebarWidth}px`,
          width: `calc(100% - ${effectiveSidebarWidth}px)`,
          transition: 'margin-left 0.3s ease, width 0.3s ease',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          minHeight: '100vh',
        }}
      >
        <RedHeader 
          searchTerm={searchTerm}
          onSearchChange={onSearchChange}
          sidebarWidth={effectiveSidebarWidth}
          selectedApp={selectedApp}
          onBackFromApp={onBackFromApp}
          onAppRefresh={onAppRefresh}
          onAppOpenNewTab={onAppOpenNewTab}
          onToggleAppFullscreen={onToggleAppFullscreen}
          isAppFullscreen={isAppFullscreen}
        />
        <Box
          sx={{
            flexGrow: 1,
            mt: '76px', // Account for header (76px from RedHeader minHeight)
            py: selectedApp ? 0 : 3,
            pr: selectedApp ? 0 : 4,
            pl: selectedApp ? 0 : 0,
            position: 'relative',
            width: '100%',
            overflow: 'hidden',
            ...(selectedApp
              ? {
                  ml: `-${appFrameOffsetPx}`,
                  width: appFrameWidthCalc,
                  maxWidth: appFrameWidthCalc,
                }
              : {}),
          }}
        >
          {typeof children === 'function' 
            ? children({ sidebarWidth: effectiveSidebarWidth })
            : children
          }
        </Box>
      </Box>
    </Box>
  );
};

export default RedesignedLayout;

