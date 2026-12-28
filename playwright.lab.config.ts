import { defineConfig, devices } from '@playwright/test';

/**
 * Browser checks for the workshop pages under `/lab/`. They are part of `npx playwright test`; this
 * file runs them alone:
 *
 *   npx playwright test -c playwright.lab.config.ts
 *
 * The pages are only built with `VITE_LAB=1`, into a folder of their own, so the build that is
 * shipped is never touched. The port follows `E2E_PORT`, so one setting moves both servers.
 * `LAB_SHOTS=<folder>` also saves a picture of every screen at every window size.
 */
const PORT = Number(process.env.E2E_LAB_PORT ?? Number(process.env.E2E_PORT ?? 4173) + 500);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export const labProject = {
  name: 'lab',
  testDir: './e2e/lab',
  use: { ...devices['Desktop Chrome'], baseURL: BASE_URL },
};

export const labServer = {
  command: 'npm run build && npm run serve:dist',
  url: `${BASE_URL}/lab/ui.html`,
  reuseExistingServer: false,
  timeout: 180_000,
  stdout: 'pipe',
  stderr: 'pipe',
  env: { E2E_PORT: String(PORT), E2E_DIST: 'dist-lab', VITE_LAB: '1' },
} as const;

export default defineConfig({
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 3 : undefined,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { trace: 'retain-on-failure' },
  projects: [labProject],
  webServer: labServer,
});
