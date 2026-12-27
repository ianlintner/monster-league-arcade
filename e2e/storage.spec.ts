import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { skateUp, skipFaceoff, waitForMatch } from './hockey-page';

/**
 * A browser that blocks site data throws as soon as a script names `localStorage`. Every page
 * must still open and play; it only forgets.
 */
async function blockStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Access is denied for this document.', 'SecurityError');
      },
    });
  });
}

test('hockey opens, asks for the setup and plays a match without storage', async ({ page }) => {
  const errors = trackErrors(page);
  await blockStorage(page);
  await page.goto('/hockey/');
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'setup');
  await page.getByTestId('hockey-faceoff').click();
  await skipFaceoff(page);
  expect(await skateUp(page)).toBeGreaterThan(0.5);
  // The other things that are remembered still work for as long as the page is open.
  await page.getByTestId('mute-toggle').click();
  await expect(page.getByTestId('mute-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-crt-toggle]').click();
  await expect(page.locator('[data-crt-toggle]')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('a hockey match link plays without storage', async ({ page }) => {
  const errors = trackErrors(page);
  await blockStorage(page);
  await page.goto('/hockey/?seed=5');
  await waitForMatch(page);
  await expect(page.getByTestId('hockey-overlay')).toBeHidden();
  expect(errors).toEqual([]);
});

test('football opens without storage, from its front door and from a link', async ({ page }) => {
  const errors = trackErrors(page);
  await blockStorage(page);
  await page.goto('/football/');
  await expect(page.locator('#setup')).toContainText(/kick/i);
  await page.goto('/football/?home=reapers&away=ghouls');
  await expect(page.locator('#game canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a football match link leaves the saved choices alone', async ({ page }) => {
  const mine = JSON.stringify({ v: 1, home: 'ghouls', away: 'deadskins', difficulty: 'nasty' });
  await page.addInitScript((value) => {
    if (!sessionStorage.getItem('seeded')) localStorage.setItem('monster-league:setup:v1', value);
    sessionStorage.setItem('seeded', '1');
  }, mine);
  await page.goto('/football/?home=reapers&away=ghouls');
  await expect(page.locator('#game canvas')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('monster-league:setup:v1'))).toBe(mine);
});
