import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * E2E configuration for the three GSN 66.6 arcade routes.
 *
 * The web server command builds the multi-page Vite bundle and then serves the
 * resulting repository-root `dist/` directory, so `npx playwright test` is
 * self-sufficient from a clean checkout.
 */
export default defineConfig({
  testDir: './e2e',
  // Sub-path smoke has its own config (playwright.subpath.config.ts): different build base.
  // Workshop pages (playwright.lab.config.ts) exist only in a VITE_LAB=1 build.
  testIgnore: ['subpath-smoke.spec.ts', 'lab/**'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run build && npm run serve:dist',
    url: `${BASE_URL}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { E2E_PORT: String(PORT) },
  },
});
