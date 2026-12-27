/**
 * The hockey match on the new stage, behind `?look=new`: the real engine underneath, real keys on
 * top, and checks on the picture the player gets.
 */
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { P1, P2, tap } from './keys';
import { WINDOWS, measureGrid, readGrid, stageCodeOf } from './stage-grid';

interface Seen {
  match: { phase: string; period: number; clock: number; carrier: string | null };
  puck: { u: number; w: number };
  /** The skater of each player. */
  steered: string[];
  camera: { u: number; w: number };
  players: { id: string; u: number; w: number; facing: number; move: string }[];
}

const see = (page: Page): Promise<Seen> =>
  page.evaluate(() => {
    const stage = (window as unknown as { __stage: Seen }).__stage;
    const { match, puck, steered, camera, players } = stage;
    return { match, puck, steered, camera, players };
  });

/** Open a match without the setup screen. */
async function open(page: Page, query = ''): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('mla.hockey.skipSetup', '1'));
  await page.goto(`/hockey/?look=new${query}`);
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect.poll(async () => (await see(page)).players.length).toBe(8);
}

const playing = (page: Page): Promise<void> =>
  expect.poll(async () => (await see(page)).match.phase, { timeout: 15_000 }).toBe('PLAY');

/** Measure from now on how far up the screen each player has steered: `gained` tells it, in feet. */
const measure = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const view = window as unknown as { __gained: number[]; __stage: Seen };
    const gained = view.__stage.steered.map(() => 0);
    view.__gained = gained;
    let last = new Map<string, number>();
    const look = (): void => {
      const { steered, players, match } = view.__stage;
      // Before a face-off the rules move everybody.
      const now = new Map(match.phase === 'PLAY' ? players.map(({ id, w }) => [id, w]) : []);
      // Who is steered may change. Only what a skater does while he is counts: nobody else is
      // moved by a key, and the computer moves all the others.
      steered.forEach((id, player) => {
        const [was, is] = [last.get(id), now.get(id)];
        if (was !== undefined && is !== undefined) gained[player]! += is - was;
      });
      last = now;
      requestAnimationFrame(look);
    };
    look();
  });
const gained = (page: Page, player: 0 | 1): Promise<number> =>
  page.evaluate((i) => (window as unknown as { __gained: number[] }).__gained[i]!, player);

for (const { name, dpr, ...viewport } of WINDOWS) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport, deviceScaleFactor: dpr });

    test('one game pixel has one size across the whole picture', async ({ page }) => {
      await open(page);
      const grid = await readGrid(page);
      expect(Number.isInteger(grid.scale)).toBe(true);
      const short = Math.min(grid.width, grid.height);
      expect(short).toBeGreaterThanOrEqual(240);
      expect(short).toBeLessThanOrEqual(320);
      expect(grid.width * grid.scale).toBeGreaterThanOrEqual(Math.floor(viewport.width * dpr));
      expect(grid.height * grid.scale).toBeGreaterThanOrEqual(Math.floor(viewport.height * dpr));
      const { broken, steps } = await measureGrid(page, grid.scale);
      expect(broken).toBe(0);
      expect(steps).toBeGreaterThan(grid.width * grid.height * 0.05);
    });
  });
}

test('keeps clear of a notch and of the bar at the lower edge', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const devtools = await page.context().newCDPSession(page);
  const insets = { top: 0, right: 47, bottom: 21, left: 47 };
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await open(page);
  const picture = await page.getByTestId('stage').boundingBox();
  expect(picture).toEqual({ x: 47, y: 0, width: 844 - 2 * 47, height: 390 - 21 });
});

for (const team of ['home', 'away'] as const) {
  test(`up skates up the screen for the ${team} team`, async ({ page }) => {
    const errors = trackErrors(page);
    await open(page, `&humans=${team}`);
    await playing(page);
    expect((await see(page)).steered).toEqual([expect.stringMatching(`^${team}-`)]);
    await measure(page);
    await page.keyboard.down(P1.up);
    // Wait for the distance, not for a time: a busy machine draws fewer frames.
    await expect.poll(() => gained(page, 0), { timeout: 8_000 }).toBeGreaterThan(8);
    await page.keyboard.up(P1.up);
    expect(errors).toEqual([]);
  });

  test(`the ${team} goalie guards the net at the bottom of the picture`, async ({ page }) => {
    await open(page, `&humans=${team}`);
    const goalie = (await see(page)).players.find((p) => p.id === `${team}-3`)!;
    expect(goalie.w).toBeLessThan(25);
    expect(goalie.facing).toBe(0);
  });
}

test('B switches the skater you steer, START holds the match and lets it go on', async ({
  page,
}) => {
  await open(page);
  await playing(page);
  await expect
    .poll(
      async () => {
        const before = await see(page);
        await tap(page, P1.B);
        await page.waitForTimeout(80);
        return (await see(page)).steered[0] !== before.steered[0];
      },
      { timeout: 15_000 },
    )
    .toBe(true);

  await tap(page, P1.START);
  await page.waitForTimeout(150);
  const held = (await see(page)).match.clock;
  await page.waitForTimeout(700);
  expect((await see(page)).match.clock).toBe(held);
  await tap(page, P1.START);
  await expect.poll(async () => (await see(page)).match.clock).toBeLessThan(held);
});

test('the setup screen comes first, and its choices reach the ice', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/hockey/?look=new');
  await expect(page.getByTestId('hockey-overlay')).toBeVisible();
  await expect(page.getByTestId('stage')).toHaveCount(0);
  await page
    .getByTestId('hockey-row-home')
    .getByRole('button', { name: /Reapers/ })
    .click();
  await page.getByTestId('hockey-row-players').getByRole('button', { name: '2 Players' }).click();
  await page.getByTestId('hockey-faceoff').click();
  await expect(page.getByTestId('stage')).toBeVisible();
  const words = await page.evaluate(
    () => (window as unknown as { __stage: { words: { score: string[] } } }).__stage.words.score,
  );
  expect(words).toContain('REAPERS 0');

  // Nothing of the page is left that could take the keys of either player.
  await playing(page);
  for (const [player, { up }] of [P1, P2].entries()) {
    await measure(page);
    await page.keyboard.down(up);
    await expect.poll(() => gained(page, player as 0 | 1), { timeout: 8_000 }).toBeGreaterThan(8);
    await page.keyboard.up(up);
  }
  expect(errors).toEqual([]);
});

test('without ?look=new the page is as before and loads nothing of the stage', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => localStorage.setItem('mla.hockey.skipSetup', '1'));
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  expect(await stageCodeOf(page, '/hockey/', '#game canvas')).toEqual([]);
  expect(asked.filter((path) => /stage/i.test(path))).toEqual([]);
  await expect(page.getByTestId('stage')).toHaveCount(0);
  await expect(page.getByTestId('gsn-chrome')).toBeVisible();
  // The same question finds the code where it is.
  const other = await context.newPage();
  expect(await stageCodeOf(other, '/hockey/?look=new', '[data-testid="stage"]')).not.toEqual([]);
});
