import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.JYOTISH_URL || 'http://jyotish.pn.net:8000';

export default defineConfig({
  testDir: './tests',
  timeout: 15000,
  use: {
    baseURL,
    headless: true,
    // The app works out transit / Chart Editor / tz steps in the browser
    // (local first, 2026-12-09). Most specs watch those requests reach the
    // server, so they run with jq_engine_local = '0' (server first, as
    // before); local-first.spec.js clears it to test the default.
    storageState: { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: 'jq_engine_local', value: '0' }] }] },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], deviceScaleFactor: 4 } },
  ],
});
