/**
 * The football match on the new stage, behind `?look=new`. The real match runs underneath; these
 * tests press real keys and look at the picture the player gets.
 */
import type { Page } from '@playwright/test';
import { trackErrors } from './errors';
import { expect, test } from './fixtures';
import { P1, tap } from './keys';
import { WINDOWS, measureGrid, stageCodeOf, type Grid } from './stage-grid';

interface Seen {
  mode: string;
  grid: Grid;
  camera: { u: number; w: number };
  carrier: { u: number; w: number; facing: number; move: string } | null;
  players: { id: string; u: number; w: number; facing: number; move: string }[];
}

const see = (page: Page): Promise<Seen> =>
  page.evaluate(() => {
    const { __mlf: match, __stage: stage } = window as unknown as {
      __mlf: { mode: string; carrierId: string | null };
      __stage: Omit<Seen, 'carrier'>;
    };
    const { mode, carrierId } = match;
    const { grid, camera, players } = stage;
    const carrier = players.find((p) => p.id === carrierId) ?? null;
    return { mode, grid, camera, players, carrier };
  });

/** What the last play was by the rules, like RUN or PASS_COMPLETE; empty before the first one. */
const lastPlay = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const { __mlf: match } = window as unknown as {
      __mlf: { session: { lastResult: { kind: string } | null } };
    };
    return match.session.lastResult?.kind ?? '';
  });

async function open(page: Page): Promise<void> {
  await page.goto('/football/?look=new');
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect.poll(async () => (await see(page)).players.length).toBe(14);
}

/** Call the play on a button and snap the ball. */
async function snap(page: Page, button: string): Promise<void> {
  await tap(page, button);
  await expect.poll(async () => (await see(page)).mode).toBe('PRE_SNAP');
  await page.waitForTimeout(700);
  await tap(page, P1.C);
  await expect.poll(async () => (await see(page)).mode).toBe('LIVE');
}

for (const { name, dpr, ...viewport } of WINDOWS) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport, deviceScaleFactor: dpr });

    test('one game pixel has one size across the whole picture', async ({ page }) => {
      await open(page);
      const { grid } = await see(page);
      expect(Number.isInteger(grid.scale)).toBe(true);
      const short = Math.min(grid.width, grid.height);
      expect(short).toBeGreaterThanOrEqual(240);
      expect(short).toBeLessThanOrEqual(320);
      // The picture covers the window, with nothing of the page around it.
      expect(grid.width * grid.scale).toBeGreaterThanOrEqual(Math.floor(viewport.width * dpr));
      expect(grid.height * grid.scale).toBeGreaterThanOrEqual(Math.floor(viewport.height * dpr));

      const { broken, steps } = await measureGrid(page, grid.scale);
      expect(broken).toBe(0);
      expect(steps).toBeGreaterThan(grid.width * grid.height * 0.1);
    });
  });
}

test('a run: huddle, snap, up runs up the screen, tackle, next down', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  expect((await see(page)).mode).toBe('PICK');
  await snap(page, P1.A);

  const before = await see(page);
  await page.keyboard.down(P1.up);
  // Wait for distances, not for a time: a busy machine draws fewer frames.
  let running = before;
  const gained = async (): Promise<number> => {
    running = await see(page);
    return (running.carrier?.w ?? 0) - before.carrier!.w;
  };
  await expect.poll(gained, { timeout: 8_000 }).toBeGreaterThan(2);
  expect(running.carrier!.facing % 7).toBeLessThanOrEqual(1);
  // The camera first goes back to the runner behind the line, then up the field with him.
  await expect
    .poll(async () => (await see(page)).camera.w, { timeout: 8_000 })
    .toBeGreaterThan(before.camera.w);
  await page.keyboard.up(P1.up);

  await expect.poll(() => lastPlay(page), { timeout: 15_000 }).toBe('RUN');
  await expect.poll(async () => (await see(page)).mode).toMatch(/^(PICK|PRE_SNAP)$/);
  expect(errors).toEqual([]);
});

test('right on the stick runs to the right of the picture', async ({ page }) => {
  await open(page);
  await snap(page, P1.A);
  const before = await see(page);
  await page.keyboard.down(P1.right);
  const gained = async (): Promise<number> =>
    ((await see(page)).carrier?.u ?? before.carrier!.u) - before.carrier!.u;
  await expect.poll(gained, { timeout: 8_000 }).toBeGreaterThan(1);
  await page.keyboard.up(P1.right);
});

/** What one frame showed of a pass. */
interface PassFrame {
  windowsOpen: boolean;
  ball: { u: number; w: number; how: string };
  receivers: { id: string; u: number; w: number }[];
}

/** Keep what every frame shows from now on, so nothing is missed on a slow machine. */
const film = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const view = window as unknown as {
      __reel: PassFrame[];
      __mlf: { windowsOpen: boolean };
      __stage: Pick<PassFrame, 'ball'> & { players: PassFrame['receivers'] };
    };
    view.__reel = [];
    const look = (): void => {
      const { ball, players } = view.__stage;
      const receivers = players.filter(({ id }) => /^home-(WR\/TE|RB2\/WR|RB1)$/.test(id));
      const { windowsOpen } = view.__mlf;
      view.__reel.push({ windowsOpen, ball: { ...ball }, receivers });
      requestAnimationFrame(look);
    };
    look();
  });

test('a pass: the windows open, the ball flies to the chosen receiver, the play ends', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await open(page);
  await snap(page, P1.C);
  await film(page);
  await tap(page, P1.C);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __mlf: { windowsOpen: boolean } }).__mlf.windowsOpen,
      ),
    )
    .toBe(true);
  // To B, because a throw that forgets the choice goes to A.
  await tap(page, P1.B);
  await expect.poll(() => lastPlay(page), { timeout: 15_000 }).toMatch(/^(PASS_|INTERCEPTION)/);

  const reel = await page.evaluate(() => (window as unknown as { __reel: PassFrame[] }).__reel);
  const flight = reel.filter(({ ball }) => ball.how === 'flying');
  expect(flight.length).toBeGreaterThan(1);
  const { ball, receivers } = flight.at(-1)!;
  const far = (r: { u: number; w: number }): number => Math.hypot(r.u - ball.u, r.w - ball.w);
  receivers.sort((a, b) => far(a) - far(b));
  expect(receivers.map(({ id }) => id)[0]).toBe('home-RB2/WR');
  expect(errors).toEqual([]);
});

test('turning the phone fits the picture again and keeps the match', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  expect((await see(page)).grid.portrait).toBe(true);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(async () => (await see(page)).grid.portrait).toBe(false);
  const { grid, players } = await see(page);
  expect(grid.width * grid.scale).toBeGreaterThanOrEqual(844 * grid.dpr);
  expect(players).toHaveLength(14);
});

test('without ?look=new nothing of the stage is loaded or linked', async ({ page, context }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  expect(await stageCodeOf(page, '/football/', '#game canvas')).toEqual([]);
  expect(asked.filter((path) => /stage/i.test(path))).toEqual([]);
  await expect(page.getByTestId('stage')).toHaveCount(0);
  for (const path of ['/', '/football/', '/hockey/']) {
    await page.goto(path);
    expect(await page.locator('a[href*="look="]').count(), path).toBe(0);
  }
  // The same question finds the code where it is.
  const other = await context.newPage();
  expect(await stageCodeOf(other, '/football/?look=new', '[data-testid="stage"]')).not.toEqual([]);
});
