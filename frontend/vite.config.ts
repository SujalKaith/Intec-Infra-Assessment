import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In dev, Vite proxies API + WebRTC signalling to the Pipecat server on :7860.
// In production the backend serves the built files itself at /app/.
const backend = 'http://localhost:7860'

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/app/' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/start': { target: backend, changeOrigin: true },
      '/sessions': { target: backend, changeOrigin: true },
    },
  },
}))
