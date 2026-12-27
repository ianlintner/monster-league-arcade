import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { join } from 'node:path';
import { screenshotDir } from './screenshot-path';
import { trackErrors } from './errors';
import { P1, tap } from './keys';

interface MlfHandle {
  phase: string;
  mode: string;
  score: { home: number; away: number };
  los: number;
  down: number;
  carrierId: string | null;
  session: {
    lastResult: { yards: number; down: number; firstDown: boolean } | null;
    playNumber: number;
  } | null;
}

function mlf(page: Page): Promise<MlfHandle> {
  return page.evaluate(() => (window as unknown as { __mlf?: MlfHandle }).__mlf!);
}

/** Map a 0-based play card index to the real P1 key that calls it (A/B/C). */
function pickKey(index: number): string {
  return ([P1.A, P1.B, P1.C] as const)[index]!;
}

/** Snapshot of the last committed down: its play number and committed yardage. */
interface Commit {
  playNumber: number;
  yards: number;
  down: number;
  firstDown: boolean;
}

function lastCommit(page: Page): Promise<Commit | null> {
  return page.evaluate(() => {
    const h = (window as unknown as { __mlf?: MlfHandle }).__mlf;
    const r = h?.session?.lastResult;
    if (!r) return null;
    return {
      playNumber: h.session!.playNumber,
      yards: r.yards,
      down: r.down,
      firstDown: r.firstDown,
    };
  });
}

/**
 * Call the first run play with real keys, snap it, hold the given stick/turbo
 * for the down, and return the committed result. Real 30 ms taps only: the
 * InputManager edge latch is what delivers them between polls.
 */
async function playFirstRun(
  page: Page,
  steer: { right: boolean; turbo: boolean },
  onMidRun?: () => Promise<void>,
): Promise<Commit> {
  await expect.poll(async () => (await mlf(page)).mode, { timeout: 5_000 }).toBe('PICK');
  await tap(page, pickKey(0));
  await expect.poll(async () => (await mlf(page)).mode, { timeout: 5_000 }).toBe('PRE_SNAP');
  const beforePlayNumber = (await mlf(page)).session?.playNumber ?? 0;
  await tap(page, P1.C);
  await expect.poll(async () => (await mlf(page)).mode, { timeout: 5_000 }).toBe('LIVE');

  if (steer.right) await page.keyboard.down(P1.right);
  if (steer.turbo) await page.keyboard.down(P1.C);
  if (onMidRun) {
    await page.waitForTimeout(1000);
    await onMidRun();
    await page.waitForTimeout(1500);
  }

  // The down develops for several seconds before the whistle/banner; give the
  // whole sequence room rather than assuming an instant tackle at the line.
  await expect
    .poll(async () => (await mlf(page)).mode, { timeout: 25_000 })
    .toMatch(/^(PICK|PRE_SNAP)$/);
  if (steer.turbo) await page.keyboard.up(P1.C);
  if (steer.right) await page.keyboard.up(P1.right);

  // The commit is synchronous with the mode flip (commitOutcome -> snap ->
  // settleToNextHuddle sets PICK), but poll for the counter itself rather than
  // relying on that ordering.
  await expect
    .poll(async () => (await mlf(page)).session?.playNumber ?? -1, { timeout: 5_000 })
    .toBe(beforePlayNumber + 1);

  const after = await lastCommit(page);
  expect(after, 'the down must commit a GameSession result').not.toBeNull();
  // Exactly one fresh play must have been committed by this down — not zero,
  // and not a stale result from an earlier down.
  expect(after!.playNumber, 'exactly one fresh play must have been committed').toBe(
    beforePlayNumber + 1,
  );
  return after!;
}

test('football boots into the play-call huddle with no console errors', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();

  const handle = await mlf(page);
  expect(handle).toBeTruthy();
  // bootstrap reaches HUDDLE_PLAYCALL after coin toss + touchback
  expect(handle.phase).toBe('HUDDLE_PLAYCALL');
  expect(handle.mode).toBe('PICK');

  await page.waitForTimeout(300);
  expect(errors).toEqual([]);

  await page.screenshot({ path: join(screenshotDir, 'football-pick.png') });
});

test('pick → snap → live down ends and the GameSession commits the result', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();

  // Call the first run play (A) with a real 30 ms tap and confirm pre-snap.
  await tap(page, pickKey(0));
  expect((await mlf(page)).phase).toBe('PRE_SNAP');
  expect((await mlf(page)).mode).toBe('PRE_SNAP');
  // Incidental capture for this gameplay test — not the deliverable art. The
  // deliverable `football-presnap.png` is written solely by screenshots.spec.ts.
  await page.screenshot({ path: join(screenshotDir, 'football-presnap-run.png') });

  // Snap into the live down with a real 30 ms C (L) tap. Keyboard edges are
  // latched between polls, so one tap is enough — poll for the mode transition
  // rather than tapping twice and misattributing a dropped edge to polling.
  await tap(page, P1.C);
  await expect.poll(async () => (await mlf(page)).mode, { timeout: 5_000 }).toBe('LIVE');

  // Steer the carrier downfield (P1 right = D) and let the down play out.
  await page.keyboard.down(P1.right);
  await page.waitForTimeout(1000);
  // Mid-run capture while the down is still live. Incidental to this gameplay
  // test; the deliverable `football-midrun.png` is written by screenshots.spec.ts.
  await page.screenshot({ path: join(screenshotDir, 'football-midrun-run.png') });
  await page.waitForTimeout(1500);
  await page.keyboard.up(P1.right);

  // The live down must conclude: after the whistle the field leaves LIVE and the
  // banner, settling into the next down (pre-snap or the next play call).
  // A run now develops for several seconds before the whistle/banner; give the
  // full sequence room rather than assuming an instant tackle at the line.
  await expect
    .poll(async () => (await mlf(page)).mode, { timeout: 20_000 })
    .toMatch(/^(PICK|PRE_SNAP)$/);

  const handle = await mlf(page);
  // A completed down must advance the GameSession and commit a real result:
  // phase leaves the transient banner, the play counter moved on, and the
  // committed yardage is a finite number the session actually applied.
  expect(handle.phase).not.toBe('PLAY_OVER_BANNER');
  const committed = handle.session?.lastResult;
  expect(committed).not.toBeNull();
  expect(Number.isFinite(committed!.yards)).toBe(true);
  expect(handle.session!.playNumber).toBeGreaterThanOrEqual(1);

  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
  await page.screenshot({ path: join(screenshotDir, 'football-post-play.png') });
});

test('steering downfield with turbo commits at least as many yards as letting go', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();

  // Idle down: call the first run play, snap it, and touch nothing.
  const idle = await playFirstRun(page, { right: false, turbo: false });

  // Give the session a beat to present the next huddle, then run the same play
  // straight downfield with turbo held — exactly what the How to Play card says.
  await page.waitForTimeout(300);
  const steered = await playFirstRun(page, { right: true, turbo: true });

  // Parity band, not just `>=`: a plain downfield stick must not be WORSE than
  // letting go, and must not turn into an un-tacklable breakaway either (the
  // bug that a bare `>=` let through at ~67 extra yards). Both halves are the
  // same play at the same down, so the committed gain should stay in one
  // possession's worth of a few yards.
  const delta = steered.yards - idle.yards;
  expect(
    delta,
    `straight + turbo committed ${steered.yards} vs idle ${idle.yards}`,
  ).toBeGreaterThanOrEqual(-0.5);
  expect(
    delta,
    `straight + turbo must not break away ${steered.yards} vs idle ${idle.yards}`,
  ).toBeLessThanOrEqual(8);
  expect(errors).toEqual([]);
});
