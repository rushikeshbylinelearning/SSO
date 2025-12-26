import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // Production build optimizations
    minify: 'terser',
    sourcemap: false, // Disable source maps in production for security
    target: 'es2015', // Support modern browsers
    cssCodeSplit: true, // Split CSS for better caching
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          mui: ['@mui/material', '@mui/icons-material', '@emotion/react', '@emotion/styled'],
          router: ['react-router-dom'],
          utils: ['axios', 'react-hot-toast']
        },
        // Optimize chunk file names
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: 'assets/[ext]/[name]-[hash].[ext]'
      }
    },
    terserOptions: {
      compress: {
        drop_console: true, // Remove all console.log statements
        drop_debugger: true, // Remove debugger statements
        pure_funcs: ['console.log', 'console.info', 'console.debug', 'console.trace'], // Remove specific console methods
        passes: 2 // Multiple passes for better optimization
      },
      format: {
        comments: false // Remove all comments
      }
    },
    // Chunk size warnings
    chunkSizeWarningLimit: 1000,
    // Report compressed size
    reportCompressedSize: true
  },
  preview: {
    port: 4173,
    host: true
  },
  define: {
    'import.meta.env.VITE_APP_ENV': '"production"'
  }
});
