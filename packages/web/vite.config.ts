import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    host: process.env.AGENTDECK_WEB_HOST || '100.72.49.52',
    port: 5173,
    allowedHosts: ['localhost', '127.0.0.1', '100.72.49.52'],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4097',
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: process.env.AGENTDECK_WEB_HOST || '100.72.49.52',
    port: 4173,
    allowedHosts: ['localhost', '127.0.0.1', '100.72.49.52'],
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
    sourcemap: true,
  },
});
