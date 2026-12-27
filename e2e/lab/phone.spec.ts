/** The interface workshop in the hand: touches alone, early thumbs, and a phone that is turned. */
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from '../errors';
import { field, open, view, words, type Box, type View } from './workshop';

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  hasTouch: true,
  isMobile: true,
});

const press = async (page: Page, v: View, b: Box): Promise<void> =>
  page.touchscreen.tap((b.x + b.w / 2) * v.grid.css, (b.y + b.h / 2) * v.grid.css);

/** Touch something once it stands still, like a person who has seen it. */
const touch = async (page: Page, id: string): Promise<void> => {
  let last = '';
  await expect(async () => {
    const v = await view(page);
    const now = JSON.stringify(v.hots.find((h) => h.id === id)?.seen ?? null);
    const still = now === last && now !== 'null';
    last = now;
    expect(still, `${id} in ${v.hots.map((h) => h.id).join(' ')}`).toBe(true);
    await press(page, v, v.hots.find((h) => h.id === id)!.seen);
  }).toPass({ timeout: 10_000, intervals: [60] });
};

test('fingers do everything: teams, arena, a trick, a play, pause', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page, 'screen=teams&seed=7');
  expect((await view(page)).device).toBe('touch');
  await touch(page, 'team:nightstalkers');
  await expect(words(page)).toContainText('Transylvania Nightstalkers');
  await touch(page, 'team:nightstalkers');
  await expect(words(page)).toContainText('Pick a rival');
  await touch(page, 'A');
  await expect(words(page)).toContainText('Pick the arena');
  await touch(page, 'arena:ectoplasm-swamp');
  await expect(words(page)).toContainText('Ectoplasm Swamp');
  await touch(page, 'A');
  await expect(words(page)).toContainText('Transylvania Nightstalkers against');
  await touch(page, 'A');
  await expect(words(page)).toContainText('Call a play. Tap A:');
  expect((await view(page)).arena).toBe('ectoplasm-swamp');
  await expect(field(page)).toHaveAttribute('data-picture', 'field-ectoplasm-swamp-tall');
  await touch(page, 'down');
  await expect(words(page)).toContainText('Choose a dirty trick');
  await touch(page, 'A');
  await expect(words(page)).toContainText('6 left, 1 set for this play');
  await touch(page, 'START');
  await expect(words(page)).toContainText('Time out');
  await touch(page, 'item:0');
  await expect(words(page)).toContainText('Call a play');
  await touch(page, 'C');
  await expect.poll(async () => (await view(page)).phase).toBe('PRE_SNAP');
  expect(errors).toEqual([]);
});

test('turning the phone lays everything out anew', async ({ page }) => {
  await open(page, 'screen=play&seed=7');
  const canvas = page.getByTestId('ui16');
  for (const [width, height, shape] of [
    [844, 390, 'wide'],
    [390, 844, 'tall'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(field(page)).toHaveAttribute('data-picture', `field-cursed-graveyard-${shape}`);
    const { grid } = await view(page);
    const size = await canvas.evaluate((c) => {
      const { width: w, height: h } = c as HTMLCanvasElement;
      return { w, h, css: [c.clientWidth, c.clientHeight] };
    });
    expect(size).toMatchObject({ w: grid.w, h: grid.h });
    expect(size.css[0]).toBeGreaterThanOrEqual(width - 1);
    expect(size.css[1]).toBeGreaterThanOrEqual(height - 1);
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await touch(page, 'C');
  await expect.poll(async () => (await view(page)).phase).toBe('PRE_SNAP');
});

test('a thumb on the strip never calls a play, however early it comes', async ({ page }) => {
  // where the strip is once everything stands still
  const rest = await open(page, 'screen=play&at=2');
  const strip = rest.hots.find((h) => h.id === 'down')!.seen;
  for (let n = 0; n < 4; n++) {
    await open(page, 'screen=play');
    await page.waitForTimeout(n * 60);
    await press(page, rest, strip);
    await expect
      .poll(async () => {
        const v = await view(page);
        return v.phase === 'HUDDLE_PLAYCALL' && v.choosing;
      })
      .toBe(true);
    await page.waitForTimeout(400);
    expect((await view(page)).phase, `after ${n * 60} ms`).toBe('HUDDLE_PLAYCALL');
    // it opens the tricks, or did nothing because the strip was not there yet
    await expect(words(page)).toContainText(/^(Choose a dirty trick|Call a play)/);
  }
});
