import { expect, test, type Page } from '@playwright/test';
import { installFakeGamepad, padStick, padTap } from './gamepad';
import { expectEveryOrderToWork, onGamepad, playTheFirstPeriod } from './hockey-hands';
import { hockeyState, playOut, skipFaceoff, waitForMatch } from './hockey-page';

/**
 * Keys, touch and gamepad all reach the hockey match through one shared
 * `InputManager`. This file is about the gamepad.
 * Playwright can't attach real hardware, so `installFakeGamepad` puts a mocked
 * standard-mapping controller at index 0 and the scene polls it through
 * `InputManager.poll()` — the same path a real controller takes.
 */

interface Mlh {
  state(): {
    phase: string;
    clock: number;
    paused: boolean;
    controlled: { id: string; x: number; y: number };
    puck: { x: number; y: number; state: string; carrier: string | null };
  };
  advance(ticks: number): void;
  isPaused(): boolean;
}

const hud = (page: Page) =>
  page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.state());

async function bootWithPad(page: Page): Promise<void> {
  await installFakeGamepad(page);
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('mla.hockey.skipSetup', '1');
    } catch {
      /* private mode */
    }
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/hockey/', { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean((window as unknown as { __mlh?: Mlh }).__mlh), null, {
    timeout: 20_000,
  });
  // The opening face-off freezes play for a few seconds; fast-forward into PLAY.
  await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.advance(320));
  await page.waitForTimeout(120);
  expect((await hud(page)).phase).toBe('PLAY');
}

test('gamepad stick skates the controlled skater through InputManager', async ({ page }) => {
  await bootWithPad(page);
  const before = await hud(page);
  // Push the left stick up (negative y on the standard mapping) and hold it.
  await padStick(page, 0, -1);
  await page.waitForTimeout(220);
  await padStick(page, 0, 0);
  const after = await hud(page);
  // Screen-up is negative world y on the rink; the skater must have moved up.
  expect(after.controlled.y).toBeLessThan(before.controlled.y - 0.5);
});

test('gamepad A shoots a carried puck and Start asks the page to pause', async ({ page }) => {
  await bootWithPad(page);
  // Skate at the puck with the stick until the controlled skater carries it.
  let state = await hud(page);
  for (let i = 0; i < 200 && state.puck.carrier !== state.controlled.id; i++) {
    const dx = state.puck.x - state.controlled.x;
    const dy = state.puck.y - state.controlled.y;
    const mag = Math.hypot(dx, dy) || 1;
    await padStick(page, dx / mag, dy / mag);
    await page.waitForTimeout(50);
    state = await hud(page);
  }
  await padStick(page, 0, 0);
  expect(state.puck.carrier).toBe(state.controlled.id);

  // A face button = shoot (the shared arcade A); once pressed the puck leaves
  // the carrier and flies. Poll for the loose moment: a nearby skater could
  // re-grab it a few ticks later, and the shot itself is what we're proving.
  const fired = await page.evaluate(async () => {
    const mlh = (window as unknown as { __mlh: Mlh }).__mlh;
    const w = window as unknown as {
      __pad: { press: (b: string) => void; release: (b: string) => void };
    };
    w.__pad.press('A');
    let sawLoose = false;
    for (let i = 0; i < 30 && !sawLoose; i++) {
      await new Promise((r) => setTimeout(r, 10));
      const s = mlh.state();
      sawLoose = s.puck.state === 'LOOSE' && s.puck.carrier === null;
    }
    w.__pad.release('A');
    return sawLoose;
  });
  expect(fired).toBe(true);

  // Gamepad Start: the same path as the P key and the toolbar Pause button.
  await padTap(page, 'START');
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'pause');
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.isPaused())).toBe(
    true,
  );
  // A second Start resumes (no overlay navigation key grabs it).
  await padTap(page, 'START');
  await expect(page.getByTestId('hockey-overlay')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.isPaused())).toBe(
    false,
  );
});

test('P key pauses and resumes exactly once, and never fights the Start edge', async ({ page }) => {
  await bootWithPad(page);
  await page.locator('#game').focus();
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'pause');
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.isPaused())).toBe(
    true,
  );
  // Let several frames pass: if KeyP had also latched as a gamepad START edge
  // the match would have toggled back to live play by now.
  await page.waitForTimeout(200);
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'pause');
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.isPaused())).toBe(
    true,
  );
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('hockey-overlay')).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.isPaused())).toBe(
    false,
  );
});

test('gamepad Start and P never clobber the results screen', async ({ page }) => {
  await bootWithPad(page);
  // Fast-forward the clock to the final horn; the results overlay opens.
  await page.evaluate(async () => {
    const mlh = (window as unknown as { __mlh: Mlh }).__mlh;
    for (let i = 0; i < 40 && mlh.state().phase !== 'MATCH_END'; i++) {
      mlh.advance(600);
      await new Promise((done) => setTimeout(done, 0));
    }
  });
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'results', {
    timeout: 15000,
  });
  // A stray controller Start must leave the results screen and the frozen
  // match exactly as they are — no pause dialog, no frozen clock behind it.
  await padTap(page, 'START');
  await page.waitForTimeout(120);
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'results');
  await expect(page.getByTestId('hockey-result')).toBeVisible();
  await expect(page.getByTestId('hockey-resume')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.isPaused())).toBe(
    false,
  );
  // Same for the keyboard P key on the results screen.
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(120);
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'results');
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.isPaused())).toBe(
    false,
  );
  // CHANGE SETUP shows the setup screen; Start/P there must not replace it.
  await page.getByTestId('hockey-change-setup').click();
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'setup');
  await padTap(page, 'START');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(120);
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'setup');
  await expect(page.getByTestId('hockey-faceoff')).toBeVisible();
});

/** Push the stick one way until the page has seen it, then let it centre again. */
async function padFlick(page: Page, x: number, y: number): Promise<void> {
  await padStick(page, x, y);
  await page.waitForTimeout(60);
  await padStick(page, 0, 0);
  await page.waitForTimeout(60);
}

test('a controller alone plays setup, How to Play, pause, results and a rematch', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await installFakeGamepad(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/hockey/');
  const overlay = page.getByTestId('hockey-overlay');
  await expect(overlay).toHaveAttribute('data-screen', 'setup');
  const toRow = async (row: string): Promise<void> => {
    for (let i = 0; i < 10 && (await overlay.getAttribute('data-active-row')) !== row; i++)
      await padFlick(page, 0, 1);
    await expect(overlay).toHaveAttribute('data-active-row', row);
  };
  await toRow('cpu');
  await padFlick(page, 1, 0);
  await expect(overlay).toHaveAttribute('data-cpu', 'normal');
  // Back to Easy: against the others a period without a single shot does happen.
  await padFlick(page, -1, 0);
  await expect(overlay).toHaveAttribute('data-cpu', 'easy');
  await toRow('howto');
  await padTap(page, 'A');
  await expect(overlay).toHaveAttribute('data-screen', 'howto');
  await padTap(page, 'B');
  await expect(overlay).toHaveAttribute('data-screen', 'setup');
  await toRow('faceoff');
  await padTap(page, 'A');
  await expect(overlay).toBeHidden();
  await skipFaceoff(page);

  // Shots fired during play must not be replayed on the menu that opens next.
  await padTap(page, 'A');
  await padTap(page, 'START');
  await expect(overlay).toHaveAttribute('data-screen', 'pause');
  await page.waitForTimeout(150);
  await expect(overlay).toHaveAttribute('data-screen', 'pause');
  await padTap(page, 'A');
  await expect(overlay).toBeHidden();
  expect((await hockeyState(page)).paused).toBe(false);

  const hands = onGamepad(page);
  await expectEveryOrderToWork(page, hands);

  // Start over from the pause menu and play that match.
  await padTap(page, 'START');
  await expect(overlay).toHaveAttribute('data-screen', 'pause');
  await padFlick(page, 0, 1);
  await expect(page.getByTestId('hockey-pause-restart')).toBeFocused();
  await padTap(page, 'A');
  await expect(overlay).toBeHidden();
  await playTheFirstPeriod(page, hands);
  await playOut(page);
  await expect(overlay).toHaveAttribute('data-screen', 'results');
  await page.waitForTimeout(800);
  await padTap(page, 'A');
  await expect(overlay).toBeHidden();
  await waitForMatch(page);

  await playOut(page);
  await expect(overlay).toHaveAttribute('data-screen', 'results');
  await page.waitForTimeout(800);
  await padFlick(page, 1, 0);
  await expect(page.getByTestId('hockey-change-setup')).toBeFocused();
  await padTap(page, 'A');
  await expect(overlay).toHaveAttribute('data-screen', 'setup');
});
