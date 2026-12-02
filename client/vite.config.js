import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The backend (npm run dev:server) runs on port 5000. These routes are passed to it, so
// http://localhost:5173/admin works too. changeOrigin stays false so the server sees the address you typed.
const toServer = { target: 'http://localhost:5000', changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': toServer, '/admin': toServer } },
});
