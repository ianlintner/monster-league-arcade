import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { trackErrors } from './errors';
import { P1, tap } from './keys';

/**
 * Interactive extra-point choice (issue #24): a human-scored touchdown must
 * hand the A/B decision to the player, with a 5-second auto-kick fallback so
 * automated playtests never hang. Every action below is a real keyboard tap;
 * `window.__mlf` is only read (plus the documented carrier-positioning seam).
 */
test.use({ viewport: { width: 1280, height: 720 } });
test.setTimeout(180_000);

interface Snap {
  mode: string;
  phase: string;
  possession: string;
  score: { home: number; away: number };
  bannerKind: string;
}

const snap = (page: Page): Promise<Snap> =>
  page.evaluate(() => {
    const h = (window as unknown as { __mlf: Snap }).__mlf;
    return {
      mode: h.mode,
      phase: h.phase,
      possession: h.possession,
      score: { ...h.score },
      bannerKind: h.bannerKind,
    };
  });

/** Score a touchdown with the real keys plus the carrier-relocation seam. */
async function scoreTouchdown(page: Page): Promise<number> {
  await page.goto('/football/?quarter=180');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect
    .poll(
      async () => {
        const s = await snap(page);
        return s.mode === 'PICK' && s.possession === 'home';
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  const before = (await snap(page)).score.home;

  await tap(page, P1.A); // Inside Gore Run
  await expect.poll(async () => (await snap(page)).mode, { timeout: 5_000 }).toBe('PRE_SNAP');
  await tap(page, P1.C); // hike
  await expect.poll(async () => (await snap(page)).mode, { timeout: 5_000 }).toBe('LIVE');
  await page.evaluate(() =>
    (
      window as unknown as { __mlf: { forceCarrierTo: (x: number, y: number) => void } }
    ).__mlf.forceCarrierTo(112, 26),
  );
  await expect
    .poll(async () => (await snap(page)).bannerKind, { timeout: 15_000 })
    .toBe('TOUCHDOWN');
  // The TD's six points are already on the board; return this baseline so the
  // caller measures only the extra point (the decision under test).
  expect((await snap(page)).score.home).toBeGreaterThan(before);
  return (await snap(page)).score.home;
}

test('real keyboard A selects the kick PAT (+1)', async ({ page }) => {
  const errors = trackErrors(page);
  const before = await scoreTouchdown(page);

  const overlay = page.getByTestId('pat-overlay');
  await expect(overlay).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('pat-kick')).toContainText('KICK PAT');
  await expect(page.getByTestId('pat-two')).toContainText('GO FOR 2');
  await expect(page.getByTestId('pat-countdown')).toContainText('AUTO-KICK IN');
  await page.screenshot({ path: 'docs/qa/pat-choice-overlay.png' });

  await tap(page, P1.A);
  await expect(overlay).toBeHidden({ timeout: 5_000 });
  const banner = ((await page.locator('#banner').textContent()) ?? '').toUpperCase();
  expect(banner).toMatch(/EXTRA POINT GOOD|PAT FAILED/);
  const delta = (await snap(page)).score.home - before;
  expect(delta).toBe(banner.includes('GOOD') ? 1 : 0);

  // No deadlock: the PAT result banner gives way to the next huddle.
  await expect
    .poll(
      async () => {
        const s = await snap(page);
        return s.phase === 'HUDDLE_PLAYCALL' || s.phase === 'GAME_OVER';
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  expect(errors).toEqual([]);
});

test('real keyboard B selects the two-point conversion (+2)', async ({ page }) => {
  const errors = trackErrors(page);
  const before = await scoreTouchdown(page);

  await expect(page.getByTestId('pat-overlay')).toBeVisible({ timeout: 15_000 });
  await tap(page, P1.B);
  await expect(page.getByTestId('pat-overlay')).toBeHidden({ timeout: 5_000 });
  const banner = ((await page.locator('#banner').textContent()) ?? '').toUpperCase();
  expect(banner).toContain('2-PT CONVERSION');
  const delta = (await snap(page)).score.home - before;
  expect(delta).toBe(banner.includes('GOOD') ? 2 : 0);

  await expect
    .poll(
      async () => {
        const s = await snap(page);
        return s.phase === 'HUDDLE_PLAYCALL' || s.phase === 'GAME_OVER';
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  expect(errors).toEqual([]);
});

test('an ignored PAT overlay auto-kicks after the countdown', async ({ page }) => {
  const errors = trackErrors(page);
  const before = await scoreTouchdown(page);
  await expect(page.getByTestId('pat-overlay')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('pat-overlay')).toBeHidden({ timeout: 10_000 });
  const banner = ((await page.locator('#banner').textContent()) ?? '').toUpperCase();
  expect(banner).toMatch(/EXTRA POINT GOOD|PAT FAILED/);
  expect((await snap(page)).score.home - before).toBe(banner.includes('GOOD') ? 1 : 0);
  expect(errors).toEqual([]);
});
