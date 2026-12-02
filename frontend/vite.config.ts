import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
// Port 5175 so this "white cards" build doesn't collide with the other frontend on 5173.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = process.env.API_PROXY_TARGET || env.API_PROXY_TARGET;
  return {
    plugins: [react()],
    server: {
      port: 5175, strictPort: true,
      proxy: target ? { '/api': { target, changeOrigin: true, rewrite: path => path.replace(/^\/api(?=\/|$)/, '') } } : undefined,
    },
    preview: { port: 4175, strictPort: true },
  };
})
