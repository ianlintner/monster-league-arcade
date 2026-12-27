import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from '../errors';
import { P1, tap } from '../keys';

/**
 * The interface workshop: every screen of the interface kit in a real browser, with the real build,
 * real keys and real touches.
 */
const SIZES = [
  { name: '1366x768', width: 1366, height: 768, dpr: 1, touch: false },
  { name: '1920x1080', width: 1920, height: 1080, dpr: 1, touch: false },
  { name: '390x844', width: 390, height: 844, dpr: 3, touch: true },
  { name: '844x390', width: 844, height: 390, dpr: 3, touch: true },
] as const;

const SHOTS: readonly [string, string][] = [
  ['title', 'screen=title&at=2.5'],
  ['play', 'screen=play&at=2.5'],
  ['tricks', 'screen=tricks&at=2.5'],
  ['live', 'screen=live&at=1'],
  ['banner-touchdown', 'screen=banner&kind=touchdown&at=1.3'],
  ['banner-goal', 'screen=banner&kind=goal&at=1.3'],
  ['banner-first-down', 'screen=banner&kind=firstDown&at=0.9'],
  ['banner-fumble', 'screen=banner&kind=fumble&at=1.3'],
  ['banner-casualty', 'screen=banner&kind=casualty&at=1.3'],
  ['banner-penalty', 'screen=banner&kind=penalty&at=1.3'],
  ['matchup', 'screen=matchup&at=2.5'],
  ['matchup-other', 'screen=matchup&at=2.5&home=nightstalkers&away=ghouls'],
  ['teams', 'screen=teams&at=2.5'],
  ['rival', 'screen=rival&at=2.5'],
  ['arena', 'screen=arena&at=2.5'],
  ['pause', 'screen=pause&at=1'],
  ['final', 'screen=final&at=2.5&seed=7'],
  ['half', 'screen=half&at=2.5&seed=7'],
];

interface View {
  screen: string;
  ready: boolean;
  grid: { w: number; h: number; zoom: number; css: number };
  hots: { id: string; box: { x: number; y: number; w: number; h: number } }[];
  cost: number;
  device: string;
  choosing: boolean;
  paused: boolean;
  phase: string | null;
}

const view = (page: Page): Promise<View> =>
  page.evaluate(() => (window as unknown as { __ui16: () => View }).__ui16());

async function open(page: Page, query: string): Promise<View> {
  await page.goto(`/lab/ui.html?${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __ui16?: () => { ready: boolean } }).__ui16?.().ready === true,
  );
  return view(page);
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.dpr,
      hasTouch: size.touch,
      isMobile: size.touch,
    });

    for (const [name, query] of SHOTS) {
      test(`${name} fills the window on whole pixels and never moves the page`, async ({
        page,
      }) => {
        const errors = trackErrors(page);
        const v = await open(page, query);
        const m = await page.evaluate(() => {
          const c = document.querySelector<HTMLCanvasElement>('[data-testid="ui16"]')!;
          const b = c.getBoundingClientRect();
          const e = document.scrollingElement!;
          return {
            box: [b.left, b.top, b.width, b.height],
            pixels: [c.width, c.height],
            scroll: [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight],
            blur: getComputedStyle(c).imageRendering,
          };
        });
        expect(m.scroll).toEqual([0, 0]);
        expect(m.blur).toBe('pixelated');
        expect(m.box.slice(0, 2)).toEqual([0, 0]);
        // one game pixel is a whole number of device pixels, in both directions
        for (const i of [0, 1]) {
          const zoom = (m.box[2 + i]! * size.dpr) / m.pixels[i]!;
          expect(zoom).toBeCloseTo(v.grid.zoom, 2);
        }
        expect(m.box[2]).toBeGreaterThanOrEqual(size.width - 0.5);
        expect(m.box[3]).toBeGreaterThanOrEqual(size.height - 0.5);
        for (const { id, box } of v.hots) {
          expect(box.w * v.grid.css, id).toBeGreaterThanOrEqual(44);
          expect(box.h * v.grid.css, id).toBeGreaterThanOrEqual(44);
          expect((box.x + box.w) * v.grid.css, id).toBeLessThanOrEqual(size.width + v.grid.css);
          expect((box.y + box.h) * v.grid.css, id).toBeLessThanOrEqual(size.height + v.grid.css);
        }
        if (process.env.LAB_SHOTS) {
          mkdirSync(process.env.LAB_SHOTS, { recursive: true });
          await page.screenshot({
            path: join(process.env.LAB_SHOTS, `${name}-${size.name}.png`),
            scale: 'device',
          });
        }
        expect(errors).toEqual([]);
      });
    }
  });
}

const words = (page: Page) => page.getByTestId('ui16-live').locator('[role="status"]');

test('keyboard: pick teams and arena, call a play, only the score stays, the next call comes', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await open(page, 'seed=7');
  await expect(words(page)).toHaveText('Monster League. Press P key to start.');
  await tap(page, P1.START);
  await expect(words(page)).toContainText('Pick your team: Boneyard Reapers');
  await tap(page, P1.right);
  await expect(words(page)).toContainText('Fester Valley Stiffs');
  await tap(page, P1.left);
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Pick a rival');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Pick the arena');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Boneyard Reapers against');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Call a play. J key:');
  await expect(page.getByTestId('ui16-score')).toContainText('Boneyard Reapers 0');
  expect((await view(page)).phase).toBe('HUDDLE_PLAYCALL');

  await tap(page, P1.down);
  await expect(words(page)).toContainText('Choose a dirty trick');
  await tap(page, P1.up);
  await expect(words(page)).toContainText('Call a play');
  await tap(page, P1.B);
  await expect.poll(async () => (await view(page)).phase).toBe('PRE_SNAP');
  await expect.poll(async () => (await view(page)).hots.map((h) => h.id)).toEqual(['START']);
  await expect(words(page)).toContainText('Call a play', { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('Start pauses, the menu restarts the match', async ({ page }) => {
  await open(page, 'screen=play');
  await tap(page, P1.START);
  await expect(words(page)).toHaveText('Time out. Resume, 1 of 3.');
  expect((await view(page)).paused).toBe(true);
  await tap(page, P1.down);
  await expect(words(page)).toHaveText('Time out. Restart, 2 of 3.');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Call a play');
  expect((await view(page)).paused).toBe(false);
});

test.describe('phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
  });

  const touch = async (page: Page, id: string): Promise<void> => {
    const v = await view(page);
    // later entries lie on top, like in the game
    const b = [...v.hots].reverse().find((h) => h.id === id)!.box;
    await page.touchscreen.tap((b.x + b.w / 2) * v.grid.css, (b.y + b.h / 2) * v.grid.css);
  };

  test('fingers do everything: teams, arena, a play, a trick, pause', async ({ page }) => {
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
    await touch(page, 'A');
    await expect(words(page)).toContainText('Call a play. Tap A:');
    await touch(page, 'down');
    await expect(words(page)).toContainText('Choose a dirty trick');
    await touch(page, 'A');
    await expect(words(page)).toContainText('5 left');
    await touch(page, 'START');
    await expect(words(page)).toContainText('Time out');
    await touch(page, 'item:0');
    await touch(page, 'C');
    await expect.poll(async () => (await view(page)).phase).toBe('PRE_SNAP');
    expect(errors).toEqual([]);
  });
});

test('badges change with the device in use', async ({ page }) => {
  await open(page, 'screen=play');
  expect((await view(page)).device).toBe('keys');
  await page.evaluate(() => {
    const pad = {
      id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: i === 13,
        touched: false,
        value: 0,
      })),
    };
    navigator.getGamepads = () => [pad as unknown as Gamepad, null, null, null];
  });
  await expect.poll(async () => (await view(page)).device).toBe('pad');
});

test('less motion: a banner is there at once, and drawing stays far below one frame', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'screen=play');
  await page.waitForTimeout(1500);
  const v = await view(page);
  expect(v.choosing).toBe(true);
  expect(v.cost, 'milliseconds to draw one picture').toBeLessThan(10);
});
