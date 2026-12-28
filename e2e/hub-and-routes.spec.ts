import { expect, test } from '@playwright/test';
import { trackErrors } from './errors';

// Route/chrome checks exercise gameplay pages, not the pre-match setup screen.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('mla.football.skipSetup', '1');
    window.localStorage.setItem('mla.hockey.skipSetup', '1');
  });
});

for (const [path, title] of [
  ['/', 'Monster League Arcade'],
  ['/football/', 'Football'],
  ['/hockey/', 'Hockey'],
] as const) {
  test(`${path} loads with GSN 66.6 chrome and no console errors`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(path);
    await expect(page).toHaveTitle(new RegExp(title));
    await expect(
      page.getByTestId('gsn-chrome').getByRole('heading', { name: 'GSN 66.6' }),
    ).toBeVisible();
    if (path !== '/') {
      await expect(page.locator('#game canvas')).toBeVisible();
      await expect(page.getByTestId('scorebug')).toBeVisible();
      await expect(page.getByTestId('control-bar')).toBeVisible();
    }
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
  });
}

test('the build that is shipped does not contain the workshop pages', async ({ request }) => {
  expect((await request.get('/football/')).status()).toBe(200);
  for (const path of ['/lab/ui.html', '/lab/', '/lab'])
    expect((await request.get(path)).status(), path).toBe(404);
});

test('hub navigates to both games and back', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('card-football').click();
  await expect(page).toHaveURL(/\/football\/$/);
  await page.getByTestId('back-hub').click();
  await page.getByTestId('card-hockey').click();
  await expect(page).toHaveURL(/\/hockey\/$/);
});

test('hub labels football and hockey as playable games', async ({ page }) => {
  await page.goto('/');
  const football = page.getByTestId('card-football');
  const hockey = page.getByTestId('card-hockey');
  await expect(football).toHaveText('Play Football');
  await expect(football).toHaveClass(/gsn-btn--cta/);
  await expect(hockey).toHaveText('Play Hockey');
  await expect(hockey).toHaveClass(/gsn-btn--cta/);
  await expect(hockey.locator('xpath=ancestor::article')).toHaveAttribute('data-status', 'live');
  await expect(page.locator('article[data-game="hockey"]')).toContainText('FULL MATCH');
});

test('hub roster inspector and CRT toggle work', async ({ page }) => {
  await page.goto('/');
  const zombie = page.getByRole('button', { name: /Fester Valley Stiffs/ });
  await expect(zombie).toHaveAccessibleName(/Fester Valley Stiffs\s+Zombies/);
  await zombie.click();
  await expect(page.getByTestId('faction-detail')).toContainText('Zombies');
  // The renamed star and the renamed coach/crest alt text are what a player sees.
  const detail = page.getByTestId('faction-detail');
  await expect(detail).toContainText('Lurch McSlab (DL)');
  await expect(page.getByTestId('faction-coach-portrait')).toHaveAttribute(
    'alt',
    'Fester Valley Stiffs coach',
  );
  for (const name of ['Boneyard Reapers', 'Fester Valley Stiffs']) {
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
  }
  const rosterText = await page.getByTestId('roster').innerText();
  expect(rosterText).not.toMatch(/deadskin/i);
  const crt = page.getByRole('button', { name: /CRT Scanlines/ });
  await expect(crt).toContainText('CRT Scanlines: OFF');
  await crt.click();
  await expect(page.locator('body')).toHaveClass(/gsn-crt-on/);
  await expect(crt).toContainText('CRT Scanlines: ON');
  await expect(crt).toHaveAttribute('aria-pressed', 'true');
  await expect(crt.locator('.gsn-crt-led')).toHaveAttribute('data-on', 'true');
  await crt.click();
  await expect(crt).toContainText('CRT Scanlines: OFF');
});

test('hub sprite preview shows a single crisp near-square frame', async ({ page }) => {
  await page.goto('/');
  const sprite = page.getByTestId('faction-spritesheet');
  await expect(sprite).toBeVisible();
  await page.waitForFunction(() => {
    const img = document.querySelector<HTMLImageElement>('[data-testid="faction-spritesheet"]');
    return img?.complete && img.naturalWidth === 48 && img.naturalHeight === 48;
  });
  const box = (await sprite.boundingBox())!;
  expect(box.width / box.height).toBeGreaterThan(0.8);
  expect(box.width / box.height).toBeLessThan(1.25);

  // Roster is an even 2x2 / 4-up grid: every button shares the same row top.
  const tops = await page
    .locator('#roster .gsn-faction')
    .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});
