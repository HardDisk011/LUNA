import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.LUNA_API_HOST ?? 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
