import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from '../errors';
import { P1, tap } from '../keys';

/**
 * The interface workshop: the screens of the interface kit in a real browser, with the real build,
 * real keys and real touches. Every window size and every text is covered by the unit tests; here it
 * is about what only a browser can show.
 */
const SIZES = [
  { name: '1366x768', width: 1366, height: 768, dpr: 1, touch: false },
  { name: '1920x1080', width: 1920, height: 1080, dpr: 1, touch: false },
  { name: '390x844', width: 390, height: 844, dpr: 3, touch: true },
  { name: '844x390', width: 844, height: 390, dpr: 3, touch: true },
] as const;

const SHOTS: readonly [string, string][] = [
  ['title', 'screen=title&at=2.5'],
  ['teams', 'screen=teams&at=2.5'],
  ['rival', 'screen=rival&at=2.5'],
  ['arena', 'screen=arena&at=2.5'],
  ['matchup', 'screen=matchup&at=2.5'],
  ['play', 'screen=play&at=2.5'],
  ['tricks', 'screen=tricks&at=2.5'],
  ['live', 'screen=live&at=1'],
  ['pause', 'screen=pause&at=1'],
  ['banner-touchdown', 'screen=banner&kind=touchdown&at=1.3'],
  ['half', 'screen=half&at=2.5&seed=7'],
  ['final', 'screen=final&at=2.5&seed=7'],
  ['tie', 'screen=tie&at=2.5&seed=7'],
];
/** Only for the pictures: `LAB_SHOTS=<folder>`. */
const MORE: readonly [string, string][] = [
  ['matchup-other', 'screen=matchup&at=2.5&home=nightstalkers&away=ghouls'],
  ['play-hellfire', 'screen=play&at=2.5&arena=brimstone-hellfire-pit'],
  ['play-swamp', 'screen=play&at=2.5&arena=ectoplasm-swamp'],
  ['banner-kickoff', 'screen=banner&kind=kickoff&at=1.1'],
  ['banner-goal', 'screen=banner&kind=goal&at=1.3'],
  ['banner-first-down', 'screen=banner&kind=firstDown&at=0.9'],
  ['banner-fumble', 'screen=banner&kind=fumble&at=1.3'],
  ['banner-casualty', 'screen=banner&kind=casualty&at=1.3'],
  ['banner-penalty', 'screen=banner&kind=penalty&at=1.3'],
  ['banner-trick', 'screen=banner&kind=trick&at=1.2'],
];
const FOLDER = process.env.LAB_SHOTS;

interface View {
  screen: string;
  ready: boolean;
  arena: string | null;
  grid: { w: number; h: number; zoom: number; css: number };
  hots: { id: string; seen: Box; box: Box }[];
  cost: number;
  device: string;
  choosing: boolean;
  paused: boolean;
  phase: string | null;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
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

    for (const [name, query] of FOLDER ? [...SHOTS, ...MORE] : SHOTS) {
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
        if (FOLDER) {
          mkdirSync(FOLDER, { recursive: true });
          const path = join(FOLDER, `${name}-${size.name}.png`);
          await page.screenshot({ path, scale: 'device' });
        }
        expect(errors).toEqual([]);
      });
    }
  });
}

const words = (page: Page) => page.getByTestId('ui16-live').locator('[role="status"]');
const actions = (page: Page) => page.getByTestId('ui16-actions');
const field = (page: Page) => page.getByTestId('field');

test('keyboard: teams and arena, a trick and a play, only the score stays, the next call comes', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await open(page, 'seed=7');
  await expect(words(page)).toHaveText('Monster League. Press P key to start.');
  await tap(page, P1.START);
  await expect(words(page)).toContainText('Pick your team: Boneyard Reapers');
  await expect(actions(page)).toContainText('J key: choose. K key: back.');
  await tap(page, P1.right);
  await expect(words(page)).toContainText('Fester Valley Stiffs');
  await tap(page, P1.left);
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Pick a rival');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Pick the arena: The Cursed Graveyard');
  await tap(page, P1.right);
  await expect(words(page)).toContainText('Brimstone Hellfire Pit');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Boneyard Reapers against');
  await expect(actions(page)).toHaveText('J key: kick off. K key: back.');
  await tap(page, P1.A);

  // the match is in the arena that was picked, and says so
  await expect(page.getByTestId('ui16-live')).toContainText('Kick off! Brimstone Hellfire Pit.');
  await expect(field(page)).toHaveAttribute('data-picture', 'field-brimstone-hellfire-pit-near');
  await expect(words(page)).toContainText('Call a play. J key:');
  await expect(actions(page)).toBeEmpty();
  await expect(page.getByTestId('ui16-score')).toContainText('Boneyard Reapers 0');
  expect((await view(page)).phase).toBe('HUDDLE_PLAYCALL');

  await tap(page, P1.down);
  await expect(words(page)).toContainText('Choose a dirty trick');
  await tap(page, P1.right);
  await expect(words(page)).toContainText('Ghoul Gas');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('6 left, 1 set for this play');
  await tap(page, P1.B);
  await expect.poll(async () => (await view(page)).phase).toBe('PRE_SNAP');
  await expect.poll(async () => (await view(page)).hots.map((h) => h.id)).toEqual(['START']);
  await expect(page.getByTestId('ui16-live')).toContainText('Dirty trick! Ghoul Gas.');
  await expect(words(page)).toContainText('Call a play', { timeout: 15_000 });

  // back at the title nothing of the match is left in the hidden text
  await page.keyboard.press('1');
  await expect(page.getByTestId('ui16-live')).toHaveText('Monster League. Press P key to start.');
  await expect(field(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test('a whole match: half time, second half, final whistle, and again', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await open(page, 'screen=play&seed=7&quarter=5');
  /** Call the first play on offer, again and again, until another screen is up. */
  const playOn = async (until: string): Promise<void> => {
    await expect(async () => {
      if ((await view(page)).choosing) await tap(page, P1.A);
      expect((await view(page)).screen).toBe(until);
    }).toPass({ timeout: 40_000, intervals: [150] });
  };
  await playOn('half');
  const live = page.getByTestId('ui16-live');
  await expect(live).toContainText('Half time.');
  await expect(actions(page)).toHaveText('J key: second half.');
  await page.waitForTimeout(700);
  await tap(page, P1.A);
  await expect(live).toContainText('Kick off!');
  await playOn('final');
  await expect(live).toContainText('Final score.');
  await expect(live).toContainText('Total yards:');
  await page.waitForTimeout(700);
  await tap(page, P1.A);
  await expect(live).toContainText('Kick off!');
  await expect(page.getByTestId('ui16-score')).toContainText('Boneyard Reapers 0');
  expect(errors).toEqual([]);
});

test('Start pauses, the menu restarts the match', async ({ page }) => {
  await open(page, 'screen=play');
  await tap(page, P1.START);
  await expect(words(page)).toHaveText('Time out. Resume, 1 of 3.');
  await expect(actions(page)).toContainText('S key: move. J key: choose. P key: resume.');
  expect((await view(page)).paused).toBe(true);
  await tap(page, P1.down);
  await expect(words(page)).toHaveText('Time out. Restart, 2 of 3.');
  await tap(page, P1.A);
  await expect(words(page)).toContainText('Call a play');
  expect((await view(page)).paused).toBe(false);
});

test('every arena has a field of its own', async ({ page }) => {
  const seen = new Set<string>();
  for (const arena of ['cursed-graveyard', 'brimstone-hellfire-pit', 'ectoplasm-swamp']) {
    const v = await open(page, `screen=live&at=1&arena=${arena}`);
    expect(v.arena).toBe(arena);
    await expect(field(page)).toHaveAttribute('data-picture', `field-${arena}-near`);
    seen.add(await field(page).evaluate((c) => (c as HTMLCanvasElement).toDataURL()));
  }
  expect(seen.size).toBe(3);
});

test('an address nobody expected still opens the title', async ({ page }) => {
  const errors = trackErrors(page);
  const v = await open(page, 'screen=constructor&seed=lots&at=1e9&arena=moon&home=__proto__');
  expect(v.screen).toBe('title');
  await expect(words(page)).toContainText('Monster League.');
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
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
});

test('badges change with a new press, not because something is held', async ({ page }) => {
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
  await expect(words(page)).toContainText('A button:');
  // the pad's button is still down, the key is newer
  await tap(page, P1.up);
  await expect.poll(async () => (await view(page)).device).toBe('keys');
  await page.waitForTimeout(300);
  expect((await view(page)).device).toBe('keys');
});

test.describe('less motion', () => {
  /** The picture `at` seconds after a banner was called. */
  const picture = async (page: Page, at: number): Promise<string> => {
    await open(page, `screen=banner&kind=touchdown&at=${at}`);
    await expect(page.getByTestId('ui16-live')).toContainText('Touchdown!');
    return page.getByTestId('ui16').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  };

  test('a banner is there at once and stands still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const [first, later] = [await picture(page, 0.05), await picture(page, 1.3)];
    expect(first === later, 'the same picture from the first moment on').toBe(true);
  });

  test('is a choice: without it the same banner slides in', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const [first, later] = [await picture(page, 0.05), await picture(page, 1.3)];
    expect(first === later).toBe(false);
  });
});

test('drawing a picture takes a small part of a frame', async ({ page }) => {
  await open(page, 'screen=play');
  await page.waitForTimeout(1500);
  const v = await view(page);
  expect(v.choosing).toBe(true);
  expect(v.cost, 'milliseconds').toBeGreaterThan(0);
  expect(v.cost, 'milliseconds').toBeLessThan(10);
});
