import type { Page } from '@playwright/test';

/**
 * Collect console errors, uncaught page errors and failed requests for the
 * given page. The returned array is appended to in place, so hold it across the
 * test and assert on it after the page has settled.
 *
 * Only the generic navigation-cancellation message is tolerated; remote font
 * failures are NOT exempt, because the hub CSP forbids third-party stylesheets
 * and any attempt to load one is a real regression.
 */
const KNOWN_BENIGN_CONSOLE = /^(\w+:\s)?net::ERR_ABORTED(\s|$)/;

export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !KNOWN_BENIGN_CONSOLE.test(m.text()))
      errors.push(`console: ${m.text()}`);
  });
  page.on('requestfailed', (r) => {
    errors.push(`requestfailed: ${r.url()} (${r.failure()?.errorText ?? 'unknown'})`);
  });
  return errors;
}
