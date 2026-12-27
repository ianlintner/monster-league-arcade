import { defineConfig, devices } from '@playwright/test';
import { labProject, labServer } from './playwright.lab.config';

const PORT = Number(process.env.E2E_PORT ?? 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * E2E configuration for the three GSN 66.6 arcade routes.
 *
 * The web server command builds the multi-page Vite bundle and then serves the
 * resulting repository-root `dist/` directory, so `npx playwright test` is
 * self-sufficient from a clean checkout. The workshop pages (project `lab`) are
 * not part of that bundle; they have a build and a server of their own.
 */
export default defineConfig({
  testDir: './e2e',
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
      // Sub-path smoke has its own config (playwright.subpath.config.ts): different build base.
      // `lab/**` alone would match every folder of that name on the way to the checkout, too, and
      // skip all tests of the games without a word.
      testIgnore: ['subpath-smoke.spec.ts', 'e2e/lab/**'],
      use: { ...devices['Desktop Chrome'] },
    },
    { ...labProject, timeout: 60_000 },
  ],
  webServer: [
    {
      command: 'npm run build && npm run serve:dist',
      url: `${BASE_URL}/`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { E2E_PORT: String(PORT) },
    },
    labServer,
  ],
});
