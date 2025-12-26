import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, mode }) => {
  // Load environment variables
  const env = loadEnv(mode, process.cwd(), '');
  
  // Determine if we're in development
  const isDev = command === 'serve';
  
  console.log(`🚀 Vite config for mode: ${mode}, command: ${command}`);
  
  return {
    plugins: [react()],
    
    // Development server configuration
    server: isDev ? {
      port: 5175,
      host: true,
      proxy: {
        '/api': {
          // CORRECTED: Ensured the target matches the backend port from your .env
          target: 'http://localhost:3003', // Backend development server
          changeOrigin: true,
          secure: false,
          configure: (proxy, _options) => {
            proxy.on('error', (err, _req, _res) => {
              console.log('🚨 Proxy error:', err.message);
            });
            proxy.on('proxyReq', (proxyReq, req, _res) => {
              console.log('📤 Proxying request:', req.method, req.url, '→', `http://localhost:3002${proxyReq.path}`);
            });
            proxy.on('proxyRes', (proxyRes, req, _res) => {
              console.log('📥 Proxy response:', proxyRes.statusCode, req.url);
            });
          },
        }
      }
    } : undefined,
    
    // Build configuration
    build: {
      minify: mode === 'production' ? 'terser' : false,
      sourcemap: mode !== 'production',
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom'],
            mui: ['@mui/material', '@mui/icons-material', '@emotion/react', '@emotion/styled'],
            router: ['react-router-dom']
          }
        }
      },
      terserOptions: mode === 'production' ? {
        compress: {
          drop_console: true,
          drop_debugger: true
        }
      } : undefined
    },
    
    // Preview configuration
    preview: {
      port: 4173,
      host: true
    },
    
    // Environment variables
    define: {
      'import.meta.env.VITE_APP_ENV': JSON.stringify(mode)
    }
  };
});