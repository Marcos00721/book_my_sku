import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

// Runs the browser at the two real public addresses, but every address is answered
// by this computer: the two sites by harness.mjs, anything else not at all.
const here = path.dirname(fileURLToPath(import.meta.url))
const cloudRun = 'bookmysku-staging-ob4uzid57a-el.a.run.app'
const vercel = 'book-my-sku.vercel.app'
const use = {
  channel: process.env.TWO_ORIGIN_BROWSER || 'chrome',
  ignoreHTTPSErrors: true,
  launchOptions: {
    args: [
      `--host-resolver-rules=MAP ${cloudRun} 127.0.0.1:5603, MAP ${vercel} 127.0.0.1:5602, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`,
    ],
  },
}

export default defineConfig({
  // TWO_ORIGIN_SUITE=1 runs the whole existing suite at both addresses instead.
  testDir: process.env.TWO_ORIGIN_SUITE ? path.join(here, '..') : here,
  testMatch: process.env.TWO_ORIGIN_SUITE ? undefined : '**/*.check.js',
  fullyParallel: true,
  projects: [
    { name: 'cloudrun', use: { ...use, baseURL: `https://${cloudRun}` } },
    { name: 'vercel', use: { ...use, baseURL: `https://${vercel}` } },
  ],
})
