import { defineConfig } from '@playwright/test'
import process from 'node:process'

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  use: {
    baseURL: 'http://127.0.0.1:5174',
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5174',
    env: {
      VITE_API_BASE_URL: '/api/v1',
      VITE_SUPABASE_URL: 'https://registration-test.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_browser_test_key',
      VITE_REGISTRATION_HOOK_ENABLED: 'true',
      VITE_REGISTRATION_TERMS_VERSION: 'v2',
      VITE_MAIL_GRAPH_CONSUMER_REDIRECT_PROFILE: 'consumer-11111111-2222-4333-8444-555555555555-web',
      VITE_MAIL_REPLY_REDIRECT_PROFILE: 'read-web',
      VITE_MAIL_GRAPH_CONSUMER_READ_REDIRECT_PROFILE: 'consumer-66666666-7777-4888-8999-000000000000-read',
    },
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_TEST_SERVER === 'true',
  },
})
