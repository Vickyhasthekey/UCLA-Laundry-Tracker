import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Optional dev proxy: with API_PROXY_TARGET set, requests to /api-proxy/* go
  // to that API from the dev server, so a deployed API whose CORS only allows
  // the CloudFront site still works from localhost. See .env.example.
  const target = env.API_PROXY_TARGET?.trim()
  return {
    plugins: [react()],
    server: target
      ? {
          proxy: {
            '/api-proxy': { target, changeOrigin: true, rewrite: (path) => path.replace(/^\/api-proxy/, '') },
          },
        }
      : undefined,
  }
})
