/**
 * The football match on the new stage, behind `?look=new`. The real match runs underneath; these
 * tests press real keys and look at the picture the player gets.
 */
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { trackErrors } from './errors';
import { expect, test } from './fixtures';
import { P1, tap } from './keys';

interface Seen {
  mode: string;
  down: number;
  possession: string;
  grid: { scale: number; width: number; height: number; dpr: number; portrait: boolean };
  camera: { u: number; w: number };
  carrier: { u: number; w: number; facing: number; move: string } | null;
  players: { id: string; u: number; w: number; facing: number; move: string }[];
}

const see = (page: Page): Promise<Seen> =>
  page.evaluate(() => {
    const { __mlf: match, __stage: stage } = window as unknown as {
      __mlf: { mode: string; down: number; possession: string; carrierId: string | null };
      __stage: Omit<Seen, 'carrier'>;
    };
    const { mode, down, possession, carrierId } = match;
    const { grid, camera, players } = stage;
    const carrier = players.find((p) => p.id === carrierId) ?? null;
    return { mode, down, possession, grid, camera, players, carrier };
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

/**
 * Every game pixel must be a square of `scale` x `scale` equal device pixels, from one edge of the
 * screenshot to the other, and neighbours must differ often enough to show it is not a bigger grid.
 */
async function measureGrid(page: Page, scale: number): Promise<{ broken: number; steps: number }> {
  const shot = await page.screenshot({ scale: 'device' });
  const { data, info } = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
  const colour = (x: number, y: number): number => {
    const at = (y * info.width + x) * info.channels;
    return (data[at]! << 16) | (data[at + 1]! << 8) | data[at + 2]!;
  };
  let broken = 0;
  let steps = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const [left, top] = [x - (x % scale), y - (y % scale)];
      if (colour(x, y) !== colour(left, top)) broken++;
      if (x === left && y === top && x > 0 && colour(x, y) !== colour(x - 1, y)) steps++;
    }
  }
  return { broken, steps };
}

for (const { name, dpr, ...viewport } of [
  { name: 'a laptop', width: 1366, height: 768, dpr: 1 },
  { name: 'a desktop', width: 1920, height: 1080, dpr: 1 },
  { name: 'an upright phone', width: 390, height: 844, dpr: 3 },
  { name: 'a sideways phone', width: 844, height: 390, dpr: 3 },
  { name: 'a laptop at 125 percent', width: 1536, height: 864, dpr: 1.25 },
]) {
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
  await page.waitForTimeout(900);
  const running = await see(page);
  await page.keyboard.up(P1.up);
  expect(running.carrier!.w - before.carrier!.w).toBeGreaterThan(2);
  expect(running.carrier!.facing % 7).toBeLessThanOrEqual(1);
  expect(running.camera.w).toBeGreaterThan(before.camera.w);

  await expect
    .poll(async () => (await see(page)).mode, { timeout: 15_000 })
    .toMatch(/^(PICK|PRE_SNAP)$/);
  expect((await see(page)).down).toBe(2);
  expect(errors).toEqual([]);
});

test('right on the stick runs to the right of the picture', async ({ page }) => {
  await open(page);
  await snap(page, P1.A);
  const before = await see(page);
  await page.keyboard.down(P1.right);
  await page.waitForTimeout(600);
  const after = await see(page);
  await page.keyboard.up(P1.right);
  expect(after.carrier!.u - before.carrier!.u).toBeGreaterThan(1);
});

test('a pass: open the windows, throw to a receiver, the play ends', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  await snap(page, P1.C);
  await page.waitForTimeout(500);
  await tap(page, P1.C);
  await page.waitForTimeout(400);
  await tap(page, P1.A);
  await expect.poll(async () => (await see(page)).mode, { timeout: 15_000 }).toBe('PICK');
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

test('without ?look=new nothing of the stage is loaded or linked', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).pathname));
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked.filter((path) => /stage/i.test(path))).toEqual([]);
  await expect(page.getByTestId('stage')).toHaveCount(0);
  for (const path of ['/', '/football/', '/hockey/']) {
    await page.goto(path);
    expect(await page.locator('a[href*="look="]').count(), path).toBe(0);
  }
});
