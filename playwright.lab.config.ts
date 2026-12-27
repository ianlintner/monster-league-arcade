import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4766);
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * Browser checks for the workshop pages under `/lab/`, which are only built with `VITE_LAB=1`.
 *
 *   npx playwright test -c playwright.lab.config.ts
 *
 * `LAB_SHOTS=<folder>` also saves a picture of every screen at every window size.
 */
export default defineConfig({
  testDir: './e2e/lab',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: process.env.CI ? 3 : undefined,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: BASE_URL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npm run serve:dist',
    url: `${BASE_URL}/lab/ui.html`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { E2E_PORT: String(PORT), VITE_LAB: '1' },
  },
});
