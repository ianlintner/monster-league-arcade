import { test as base, expect } from '@playwright/test';

/**
 * `test` with the first-run controls card pre-dismissed. The card swallows the first
 * key press by design, so gameplay specs that tap a play key right after load seed
 * `mla.football.seenControls` before the page scripts run. The same init script
 * sets the explicit ML-LEAGUE L2 seam `mla.football.skipSetup = '1'`, so those
 * specs boot straight into gameplay without the new pre-match setup screen.
 * `onboarding.spec.ts` and `setup-screen.spec.ts` import `@playwright/test`
 * directly so they see the true first-run experience.
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      window.localStorage.setItem('mla.football.seenControls', '1');
      window.localStorage.setItem('mla.football.skipSetup', '1');
    });
    await use(context);
  },
});

export { expect };
