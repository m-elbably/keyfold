import { defineConfig, devices } from '@playwright/test';

const PORT = 8789;

// End-to-end tests drive the production build served by the real Worker (wrangler dev),
// with a fresh local D1/R2 every run, so registration always starts on an empty instance.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    // The JWT secret only signs tokens for this throwaway local instance.
    command: `rm -rf .wrangler/e2e-run && npm run build && npx wrangler dev --port ${PORT} --ip 127.0.0.1 --persist-to .wrangler/e2e-run --var JWT_SECRET:e2e-local-only-not-a-real-secret-000000`,
    url: `http://127.0.0.1:${PORT}/`,
    timeout: 180_000,
    reuseExistingServer: false,
    stdout: 'ignore',
  },
});
