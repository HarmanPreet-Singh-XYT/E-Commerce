import { defineConfig } from '@playwright/test';

/**
 * Drives an already-running stack (Postgres + Express on :3500 + Next on :3000).
 * See scripts/e2e.sh at the repo root, which boots everything and runs this.
 */
export default defineConfig({
  testDir: './tests',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The cookie banner is covered by its own test; everywhere else it would only sit over the page.
    storageState: { cookies: [], origins: [{ origin: process.env.E2E_BASE_URL ?? 'http://localhost:3000', localStorage: [{ name: 'cookieConsent.v1', value: 'declined' }] }] },
  },
});
