/** What the browser tests of the new stage share. */
import { expect, type Page } from '@playwright/test';
import sharp from 'sharp';

/** Windows the stage must look right in: real screens, both ways up, and an odd pixel ratio. */
export const WINDOWS = [
  { name: 'a laptop', width: 1366, height: 768, dpr: 1 },
  { name: 'a desktop', width: 1920, height: 1080, dpr: 1 },
  { name: 'an upright phone', width: 390, height: 844, dpr: 3 },
  { name: 'a sideways phone', width: 844, height: 390, dpr: 3 },
  { name: 'a phone with an odd pixel ratio', width: 412, height: 915, dpr: 2.625 },
  { name: 'a laptop at 125 percent', width: 1536, height: 864, dpr: 1.25 },
  { name: 'a laptop zoomed to 110 percent', width: 1242, height: 698, dpr: 1.1 },
] as const;

export interface Grid {
  scale: number;
  width: number;
  height: number;
  dpr: number;
  portrait: boolean;
}

export const readGrid = (page: Page): Promise<Grid> =>
  page.evaluate(() => (window as unknown as { __screen: { grid: Grid } }).__screen.grid);

/**
 * Take the picture the player sees and check it pixel by pixel: every game pixel must be a square
 * of `scale` x `scale` equal device pixels, from one edge to the other. `steps` counts how often
 * two neighbouring game pixels differ, which shows that the grid is not really a coarser one.
 */
export async function measureGrid(
  page: Page,
  scale: number,
): Promise<{ broken: number; steps: number }> {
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

/**
 * How much of the picture the player gets to see: the share of its pixels that have the same colour
 * on the screen as in memory. Whatever lies over it, or darkens it, changes them. Only for moments in
 * which nothing much moves, because the match goes on in between.
 */
export async function pictureOnScreen(page: Page): Promise<number> {
  const { grid, painted, at } = await page.evaluate(() => {
    const { picture, grid } = (
      window as unknown as { __screen: { picture: { pixels: Uint32Array }; grid: Grid } }
    ).__screen;
    const box = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    return { grid, painted: [...picture.pixels], at: { x: box.x, y: box.y } };
  });
  const shot = await page.screenshot({ scale: 'device' });
  const { data, info } = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
  let same = 0;
  let all = 0;
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const [left, top] = [
        Math.round(at.x * grid.dpr) + x * grid.scale,
        Math.round(at.y * grid.dpr) + y * grid.scale,
      ];
      if (left >= info.width || top >= info.height) continue;
      const from = (top * info.width + left) * info.channels;
      // A pixel of the picture keeps its red in the lowest byte.
      const seen = data[from]! | (data[from + 1]! << 8) | (data[from + 2]! << 16);
      all++;
      if (seen === (painted[y * grid.width + x]! & 0xffffff)) same++;
    }
  }
  return same / all;
}

/**
 * Open a page and tell which of its scripts hold code of the stage. They are known by a file name
 * that only the stage asks for: whatever the build calls a script and how small it makes it, the
 * name stays in it.
 */
export async function stageCodeOf(page: Page, address: string, shows: string): Promise<string[]> {
  const scripts: Promise<{ path: string; code: string }>[] = [];
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (path.endsWith('.js')) scripts.push(response.text().then((code) => ({ path, code })));
  });
  await page.goto(address);
  await expect(page.locator(shows)).toBeVisible();
  await page.waitForLoadState('networkidle');
  const loaded = await Promise.all(scripts);
  expect(loaded.length).toBeGreaterThan(0);
  return loaded
    .filter(({ code }) => code.includes('assets/stage/props.json'))
    .map(({ path }) => path);
}
