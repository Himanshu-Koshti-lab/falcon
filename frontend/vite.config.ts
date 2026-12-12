import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In dev, the Express server runs on :8099 and Vite proxies /api to it.
// Point it elsewhere with API_TARGET, e.g. API_TARGET=http://localhost:8199 (the kind port-forward).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5177,
    proxy: {
      '/api': { target: process.env.API_TARGET ?? 'http://localhost:8099', changeOrigin: true },
    },
  },
})
