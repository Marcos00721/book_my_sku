import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const root = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const target = env.API_PROXY_TARGET || 'http://127.0.0.1:3000'
  // Optional local HTTPS (e.g. certificates from mkcert). Connecting Outlook needs
  // the app and API on one HTTPS origin because Microsoft sign-in uses a secure cookie.
  const https = env.DEV_HTTPS_CERT && env.DEV_HTTPS_KEY
    ? { cert: fs.readFileSync(env.DEV_HTTPS_CERT), key: fs.readFileSync(env.DEV_HTTPS_KEY) }
    : undefined
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(root, 'src'),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      open: false,
      https,
      proxy: {
        // Microsoft's redirect must reach the API with the browser's Host header,
        // which the backend compares with its configured callback URL.
        '/api/v1/mail/graph/callback': { target, changeOrigin: false },
        '/api': { target, changeOrigin: true },
      },
    },
  }
})
