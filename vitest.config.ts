import { defineConfig } from 'vitest/config';

/**
 * Root Vitest configuration. Runs every package's unit suite from the repository
 * root (`npm test`) against a jsdom environment so design-system, input-manager
 * and DOM helper tests can exercise real browser globals.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: false,
    include: ['packages/**/src/**/*.test.ts', 'apps/**/src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    passWithNoTests: false,
    // for a test that hangs, not for a machine that is busy with other things
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ['default'],
  },
});
