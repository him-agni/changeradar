import { defineConfig } from '@playwright/test';

/**
 * Browser tests of the real panel, served by the local preview with a stand-in Forge bridge over the
 * demo story (see preview/bridge.ts for the query options that simulate the backend).
 * Locally they use the installed Chrome; in CI, Playwright's own Chromium.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5181',
    channel: process.env.CI ? undefined : 'chrome',
    viewport: { width: 760, height: 1100 },
  },
  webServer: {
    command: 'npx vite --config vite.preview.config.mts --port 5181 --host 127.0.0.1',
    url: 'http://127.0.0.1:5181',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
