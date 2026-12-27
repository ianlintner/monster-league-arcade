import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { trackErrors } from './errors';
import { P1, P2, tap } from './keys';

/**
 * Interactive extra-point choice (issue #24): a human-scored touchdown must
 * hand the A/B decision to the player, with a 5-second auto-kick fallback so
 * automated playtests never hang. Every play-call, snap, turnover/punt and PAT
 * decision below is driven by real keyboard or pointer events; `window.__mlf`
 * is read for assertions only, plus the documented `forceCarrierTo` end-zone
 * positioning seam (never mutating `session.possession`, bracket or score).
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

test('a pointer/touch tap on KICK PAT commits the kick exactly once', async ({ page }) => {
  const errors = trackErrors(page);
  const before = await scoreTouchdown(page);
  await expect(page.getByTestId('pat-overlay')).toBeVisible({ timeout: 15_000 });

  await page.getByTestId('pat-kick').click();
  await expect(page.getByTestId('pat-overlay')).toBeHidden({ timeout: 5_000 });
  const banner = ((await page.locator('#banner').textContent()) ?? '').toUpperCase();
  expect(banner).toMatch(/EXTRA POINT GOOD|PAT FAILED/);
  expect((await snap(page)).score.home - before).toBe(banner.includes('GOOD') ? 1 : 0);
  // No focused button survives the DOM swap to swallow the next key press.
  const active = await page.evaluate(() => ({
    testid: document.activeElement?.getAttribute('data-testid') ?? null,
    tag: document.activeElement?.tagName ?? '',
  }));
  expect(active.testid).toBeNull();
  expect(active.tag).not.toBe('BUTTON');
  expect(errors).toEqual([]);
});

test('a pointer/touch tap on GO FOR 2 commits the conversion', async ({ page }) => {
  const errors = trackErrors(page);
  const before = await scoreTouchdown(page);
  await expect(page.getByTestId('pat-overlay')).toBeVisible({ timeout: 15_000 });

  await page.getByTestId('pat-two').click();
  await expect(page.getByTestId('pat-overlay')).toBeHidden({ timeout: 5_000 });
  const banner = ((await page.locator('#banner').textContent()) ?? '').toUpperCase();
  expect(banner).toContain('2-PT CONVERSION');
  expect((await snap(page)).score.home - before).toBe(banner.includes('GOOD') ? 2 : 0);
  expect(errors).toEqual([]);
});

/** Flip possession to P2 (away) in 2P hot-seat via real P1 downs and a 4th-down punt. */
async function turnOverToAwayByKeyboard(page: Page): Promise<void> {
  await page.goto('/football/?players=2&quarter=180');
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
  const controllers = await page.evaluate(() =>
    (
      window as unknown as { __mlf: { controllers: () => { home: string; away: string } } }
    ).__mlf.controllers(),
  );
  expect(controllers).toEqual({ home: 'P1', away: 'P2' });

  // Read-only watcher: a 2P exhibition must never invoke the CPU coach.
  await page.evaluate(() => {
    const watch: { cpuCalls: string[] } = { cpuCalls: [] };
    (window as unknown as { __patCpuWatch: typeof watch }).__patCpuWatch = watch;
    window.setInterval(() => {
      const h = (window as unknown as { __mlf?: { cpuPlayId?: string | null } }).__mlf;
      if (h?.cpuPlayId) watch.cpuCalls.push(h.cpuPlayId);
    }, 16);
  });

  const deadline = Date.now() + 90_000;
  for (;;) {
    const s = await page.evaluate(() => {
      const h = (window as unknown as { __mlf: { mode: string; possession: string; down: number } })
        .__mlf;
      return { mode: h.mode, possession: h.possession, down: h.down };
    });
    if (s.possession === 'away' && s.mode === 'PICK') break;
    expect(Date.now(), `home possession never flipped to away (${JSON.stringify(s)})`).toBeLessThan(
      deadline,
    );
    if (s.possession !== 'home' || s.mode !== 'PICK') {
      await page.waitForTimeout(100);
      continue;
    }
    if (s.down >= 4) {
      await tap(page, P1.A); // Punt
      await expect.poll(async () => (await snap(page)).mode, { timeout: 5_000 }).toBe('PRE_SNAP');
      await tap(page, P1.C); // snap into the kick meter
      // The snap tap's release can itself lock the kick meter (a held C at the
      // snap accumulates hold time, and releasing it resolves the punt), so the
      // LIVE meter and the 2.2s result banner are both transient: on a busy
      // machine both can come and go before a poll samples them. Hold C once
      // more to cover either case, then wait for the condition the loop below
      // actually needs — P2's huddle — instead of a banner that may have expired.
      await page.keyboard.down(P1.C);
      await page.waitForTimeout(350);
      await page.keyboard.up(P1.C);
      await expect
        .poll(
          async () => {
            const s = await snap(page);
            return s.mode === 'PICK' && s.possession === 'away';
          },
          { timeout: 20_000 },
        )
        .toBe(true);
      continue;
    }
    await tap(page, P1.A); // Inside Gore Run
    await expect.poll(async () => (await snap(page)).mode, { timeout: 5_000 }).toBe('PRE_SNAP');
    await tap(page, P1.C); // hike
    await expect.poll(async () => (await snap(page)).mode, { timeout: 5_000 }).toBe('LIVE');
    // Retreat toward own end zone so the drive reaches 4th down quickly without a first down.
    await page.keyboard.down(P1.left);
    await page.waitForTimeout(450);
    await page.keyboard.up(P1.left);
    await expect.poll(async () => (await snap(page)).mode, { timeout: 20_000 }).not.toBe('LIVE');
  }

  await expect(page.getByTestId('huddle-player')).toContainText('P2');
  await expect(page.locator('.gsn-control-bar__prompt')).toContainText('[A=Z]');
}

/** Reach away offense via real keys, then score using the carrier-relocation seam. */
async function scoreAwayTouchdownIn2P(page: Page): Promise<number> {
  await turnOverToAwayByKeyboard(page);
  const beforeTd = (await snap(page)).score.away;

  await tap(page, P2.A);
  await expect.poll(async () => (await snap(page)).mode, { timeout: 5_000 }).toBe('PRE_SNAP');
  await tap(page, P2.C);
  await expect.poll(async () => (await snap(page)).mode, { timeout: 5_000 }).toBe('LIVE');
  await page.evaluate(() =>
    (
      window as unknown as { __mlf: { forceCarrierTo: (x: number, y: number) => void } }
    ).__mlf.forceCarrierTo(112, 26),
  );
  await expect
    .poll(async () => (await snap(page)).bannerKind, { timeout: 15_000 })
    .toBe('TOUCHDOWN');
  // TD's six points are already on the board; return this baseline for the PAT delta.
  expect((await snap(page)).score.away).toBeGreaterThan(beforeTd);
  const cpuCalls = await page.evaluate(
    () => (window as unknown as { __patCpuWatch: { cpuCalls: string[] } }).__patCpuWatch.cpuCalls,
  );
  expect(cpuCalls, 'no CPU coach may call a play in 2P').toEqual([]);
  return (await snap(page)).score.away;
}

test('P2 (away) keyboard Z selects the kick PAT (+1) after a real possession flip', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const before = await scoreAwayTouchdownIn2P(page);

  const overlay = page.getByTestId('pat-overlay');
  await expect(overlay).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('pat-kick')).toContainText('[Z]');
  await expect(page.getByTestId('pat-two')).toContainText('[X]');
  // P1 keys must not answer P2's away-team PAT choice.
  await tap(page, P1.A);
  await tap(page, P1.B);
  await expect(overlay).toBeVisible();

  await tap(page, P2.A);
  await expect(overlay).toBeHidden({ timeout: 5_000 });
  const banner = ((await page.locator('#banner').textContent()) ?? '').toUpperCase();
  expect(banner).toMatch(/EXTRA POINT GOOD|PAT FAILED/);
  expect((await snap(page)).score.away - before).toBe(banner.includes('GOOD') ? 1 : 0);
  expect(errors).toEqual([]);
});

test('P2 (away) keyboard X selects the two-point conversion (+2) after a real possession flip', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const before = await scoreAwayTouchdownIn2P(page);

  const overlay = page.getByTestId('pat-overlay');
  await expect(overlay).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('pat-kick')).toContainText('[Z]');
  await expect(page.getByTestId('pat-two')).toContainText('[X]');
  await tap(page, P2.B);
  await expect(overlay).toBeHidden({ timeout: 5_000 });
  const banner = ((await page.locator('#banner').textContent()) ?? '').toUpperCase();
  expect(banner).toContain('2-PT CONVERSION');
  expect((await snap(page)).score.away - before).toBe(banner.includes('GOOD') ? 2 : 0);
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
