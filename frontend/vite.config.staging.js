import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // Staging build with source maps for debugging
    minify: 'terser',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          mui: ['@mui/material', '@mui/icons-material', '@emotion/react', '@emotion/styled'],
          router: ['react-router-dom']
        }
      }
    }
  },
  preview: {
    port: 4173,
    host: true
  },
  define: {
    'import.meta.env.VITE_APP_ENV': '"staging"'
  }
});
