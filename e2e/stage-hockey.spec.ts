/**
 * The hockey match on the new stage, behind `?look=new`: the real engine underneath, real keys on
 * top, and checks on the picture the player gets.
 */
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { P1, tap } from './keys';
import { WINDOWS, measureGrid, readGrid } from './stage-grid';

interface Seen {
  match: { phase: string; period: number; clock: number; carrier: string | null };
  puck: { u: number; w: number };
  steered: string | null;
  camera: { u: number; w: number };
  players: { id: string; u: number; w: number; facing: number; move: string }[];
}

const see = (page: Page): Promise<Seen> =>
  page.evaluate(() => {
    const stage = (window as unknown as { __stage: Seen }).__stage;
    const { match, puck, steered, camera, players } = stage;
    return { match, puck, steered, camera, players };
  });

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/hockey/?look=new${query}`);
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect.poll(async () => (await see(page)).players.length).toBe(8);
}

const playing = (page: Page): Promise<void> =>
  expect.poll(async () => (await see(page)).match.phase, { timeout: 15_000 }).toBe('PLAY');

const steered = ({ players, steered: id }: Seen) => players.find((p) => p.id === id)!;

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

for (const team of ['home', 'away'] as const) {
  test(`up skates up the screen for the ${team} team`, async ({ page }) => {
    const errors = trackErrors(page);
    await open(page, `&humans=${team}`);
    await playing(page);
    const before = await see(page);
    expect(before.steered).toMatch(new RegExp(`^${team}-`));
    // Wait for the distance, not for a time: a busy machine draws fewer frames.
    const gained = async (): Promise<number> => {
      const same = (await see(page)).players.find((p) => p.id === before.steered);
      return same ? same.w - steered(before).w : 0;
    };
    await page.keyboard.down(P1.up);
    await expect.poll(gained, { timeout: 8_000 }).toBeGreaterThan(8);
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
        return (await see(page)).steered !== before.steered;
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

test('without ?look=new the page is as before and loads nothing of the stage', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  await page.goto('/hockey/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked.filter((path) => /stage/i.test(path))).toEqual([]);
  await expect(page.getByTestId('stage')).toHaveCount(0);
});
