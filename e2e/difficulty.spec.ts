import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { P1, tap } from './keys';

/**
 * ML-LEAGUE ticket 3 acceptance: CPU difficulty (easy / normal / nasty).
 *
 * Drives the game with real keyboard events only; `window.__mlf` is read for
 * assertions, and query params (`?difficulty=`, `?quarter=`) are used for setup
 * only:
 *   (a) Setup screen chooses Nasty by keyboard and kicks off -> `__mlf.setup().difficulty === 'nasty'`.
 *   (b) `?difficulty=nasty&quarter=30` -> nasty CPU spends a nasty charge on its first possession.
 *   (c) `?difficulty=easy&quarter=10` -> easy CPU spends none over the full match.
 */

test.use({ viewport: { width: 1280, height: 720 } });
test.setTimeout(300_000);

interface Snap {
  phase: string;
  mode: string;
  down: number;
  possession: string;
  cpuPlayId: string | null;
  awayNasties: string[];
}

const snap = (page: Page): Promise<Snap> =>
  page.evaluate(() => {
    const h = (window as unknown as { __mlf?: Record<string, unknown> }).__mlf ?? {};
    const session = h.session as {
      nastyLog?: { team: string; kind: string }[];
    } | null;
    const awayNasties = (session?.nastyLog ?? [])
      .filter((entry) => entry.team === 'away')
      .map((entry) => entry.kind);
    return {
      phase: String(h.phase ?? ''),
      mode: String(h.mode ?? ''),
      down: Number(h.down ?? 1),
      possession: String(h.possession ?? ''),
      cpuPlayId: (h.cpuPlayId as string | null) ?? null,
      awayNasties,
    };
  });

async function press(page: Page, key: string, count = 1): Promise<void> {
  for (let i = 0; i < count; i += 1) await tap(page, key);
}

async function handPossessionToCpu(page: Page): Promise<void> {
  const deadline = Date.now() + 180_000;
  for (;;) {
    const s = await snap(page);
    if (s.possession === 'away') break;
    expect(Date.now(), 'home possession never flipped to CPU in time').toBeLessThan(deadline);
    if (s.mode === 'PICK' || s.mode === 'PRE_SNAP') {
      await tap(page, P1.C);
      await page.waitForTimeout(80);
    } else {
      await page.waitForTimeout(150);
    }
  }
  await expect
    .poll(
      async () => {
        const s = await snap(page);
        return s.possession === 'away' && s.mode === 'PICK' && s.cpuPlayId !== null;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}

test('setup screen picks Nasty by keyboard and boots with difficulty=nasty', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/');
  const screen = page.getByTestId('setup-screen');
  await expect(screen).toBeVisible();

  // Row 0 (home) -> 1 (away) -> 2 (arena) -> 3 (players, stay 1P) -> 4 (difficulty) -> Nasty.
  await press(page, P1.down, 4);
  await press(page, P1.right);
  await expect(page.getByTestId('option-difficulty-nasty')).toHaveAttribute('aria-pressed', 'true');

  // Row 5 (kickoff) and confirm.
  await press(page, P1.down);
  await press(page, P1.A);
  await expect(screen).toHaveCount(0);
  await expect(page.locator('#game canvas')).toBeVisible();

  await expect
    .poll(() =>
      page.evaluate(() => {
        const mlf = (window as unknown as { __mlf?: { setup: () => { difficulty: string } } })
          .__mlf;
        return mlf?.setup().difficulty;
      }),
    )
    .toBe('nasty');
  const badge = page.getByTestId('difficulty-badge');
  await expect(badge).toHaveAttribute('data-difficulty', 'nasty');
  await expect(badge).toHaveText('CPU: NASTY');
  expect(errors).toEqual([]);
});

test('nasty CPU spends a nasty charge on its first possession', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/?difficulty=nasty&quarter=30');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect.poll(async () => (await snap(page)).mode, { timeout: 10_000 }).toBe('PICK');

  await handPossessionToCpu(page);

  const deadline = Date.now() + 180_000;
  let downsSeen = 0;
  for (;;) {
    const s = await snap(page);
    expect(Date.now(), 'CPU possession never finished in time').toBeLessThan(deadline);
    if (s.awayNasties.length >= 1) break;
    if (s.possession !== 'away' || s.phase === 'GAME_OVER') {
      expect(downsSeen).toBeGreaterThanOrEqual(1);
      break;
    }
    if (s.mode === 'BANNER') downsSeen += 1;
    await page.waitForTimeout(120);
  }

  const after = await snap(page);
  expect(after.awayNasties.length).toBeGreaterThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('easy CPU spends no nasty charges over a full match', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/?difficulty=easy&quarter=10');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect.poll(async () => (await snap(page)).mode, { timeout: 10_000 }).toBe('PICK');

  const badge = page.getByTestId('difficulty-badge');
  await expect(badge).toHaveAttribute('data-difficulty', 'easy');
  await expect(badge).toHaveText('CPU: EASY');

  const deadline = Date.now() + 240_000;
  for (;;) {
    const s = await snap(page);
    if (s.phase === 'GAME_OVER') break;
    expect(Date.now(), 'easy match did not reach GAME_OVER in time').toBeLessThan(deadline);
    if (s.possession === 'away') {
      await page.waitForTimeout(200);
      continue;
    }
    if (s.mode === 'PICK') {
      await tap(page, s.down >= 4 ? P1.C : P1.A);
      await page.waitForTimeout(80);
    } else if (s.mode === 'PRE_SNAP') {
      await tap(page, P1.C);
      await page.waitForTimeout(80);
    } else if (s.mode === 'LIVE') {
      await page.keyboard.down(P1.right);
      await page.waitForTimeout(700);
      await page.keyboard.up(P1.right);
    } else {
      await page.waitForTimeout(150);
    }
  }

  const finalSnap = await snap(page);
  expect(finalSnap.awayNasties).toEqual([]);
  expect(errors).toEqual([]);
});
