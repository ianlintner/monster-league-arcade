/**
 * A visit to football in the new look, from its title: teams, match-up, a whole drive, a whole match
 * and the next one. Real keys or real fingers do everything; the tests only watch.
 */
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { WINDOWS, measureGrid, readGrid } from './stage-grid';
import { drawnAt, glance, heard, onGlass, onKeys, playUntil, type Hands } from './stage-hands';

const phone = { deviceScaleFactor: 3, hasTouch: true, isMobile: true };
const choosing = (page: Page) => async (): Promise<boolean | undefined> =>
  (await glance(page))?.choosing;

/** From the title to the first cards. `look` is called on every screen on the way. */
async function toTheCards(
  page: Page,
  hands: Hands,
  look: (screen: string) => Promise<void> = async () => {},
): Promise<void> {
  await expect.poll(() => heard(page), { timeout: 20_000 }).toMatch(/^Monster League/);
  await look('title');
  await hands.press('START');
  await expect.poll(() => heard(page)).toMatch(/^Pick your team/);
  await look('teams');
  await hands.press('A');
  await expect.poll(() => heard(page)).toMatch(/ against /);
  await look('match-up');
  await hands.press('A');
  await expect.poll(choosing(page), { timeout: 15_000 }).toBe(true);
  await look('cards');
}

/** Notes the size and the place of everything on every frame from now on. */
const watchThePage = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { __places: Set<string> }).__places = seen;
    const look = (): void => {
      const { x, y, width, height } = document
        .querySelector('[data-testid="stage"]')!
        .getBoundingClientRect();
      const { scrollWidth, scrollHeight } = document.documentElement;
      seen.add([x, y, width, height, scrollWidth, scrollHeight, scrollX, scrollY].join(' '));
      requestAnimationFrame(look);
    };
    look();
  });
const places = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...(window as unknown as { __places: Set<string> }).__places]);

/** A drive from the title to its end: points, or the ball is theirs. */
async function driveFromTheTitle(page: Page, hands: Hands): Promise<void> {
  const errors = trackErrors(page);
  await toTheCards(page, hands);
  await watchThePage(page);
  const { last } = await playUntil(page, hands, (now) => !now.mine || now.score.home > 0, 200);
  expect(last!.points || last!.turnover, JSON.stringify(last)).toBe(true);
  // the page around the picture never moved, whatever the result of a play was
  expect(await places(page)).toHaveLength(1);
  expect(errors).toEqual([]);
}

test('a whole drive from the title, with the keyboard', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/football/?look=new');
  await driveFromTheTitle(page, onKeys(page));
});

test.describe('on a sideways phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, ...phone });

  test('a whole drive from the title, with two thumbs', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/football/?look=new');
    await driveFromTheTitle(page, await onGlass(page));
  });
});

test('a whole match to the final score, and the next one at once', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = trackErrors(page);
  await page.goto('/football/?look=new&quarter=10');
  const hands = onKeys(page);
  await toTheCards(page, hands);
  const canvas = await page.locator('canvas').elementHandle();
  const { quarter } = await playUntil(page, hands, ({ over }) => over, 260);
  expect(quarter).toBe(4);
  expect(await heard(page)).toMatch(/Final score/);

  // the numbers count up first
  await expect.poll(() => drawnAt(page, 'A')).not.toBeNull();
  await hands.press('A');
  await expect.poll(choosing(page), { timeout: 15_000 }).toBe(true);
  expect(await glance(page)).toMatchObject({ quarter: 1, score: { home: 0, away: 0 } });
  // no page was loaded and no picture was made for it
  expect(await canvas!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the teams of the last visit are there again', async ({ page }) => {
  await page.goto('/football/?look=new');
  const hands = onKeys(page);
  await expect.poll(() => heard(page)).toMatch(/^Monster League/);
  await hands.press('START');
  await expect.poll(() => heard(page)).toMatch(/^Pick your team: Boneyard Reapers/);
  // a push that a busy machine takes for two brings back the first team: then once more
  await expect(async () => {
    await hands.steer('right');
    await page.waitForTimeout(60);
    await hands.steer();
    expect(await heard(page)).toMatch(/^Pick your team: Fester Valley Stiffs/);
  }).toPass();
  await hands.press('A');
  await expect.poll(() => heard(page)).toMatch(/^Fester Valley Stiffs against Boneyard Reapers/);
  await page.reload();
  await expect.poll(() => heard(page)).toMatch(/^Monster League/);
  await hands.press('START');
  await expect.poll(() => heard(page)).toMatch(/^Pick your team: Fester Valley Stiffs/);
});

for (const { name, dpr, ...viewport } of WINDOWS) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport, deviceScaleFactor: dpr });

    test('one game pixel has one size on every screen', async ({ page }) => {
      test.setTimeout(120_000);
      await page.goto('/football/?look=new');
      const hands = onKeys(page);
      const look = async (screen: string): Promise<void> => {
        const grid = await readGrid(page);
        expect(Number.isInteger(grid.scale)).toBe(true);
        const short = Math.min(grid.width, grid.height);
        expect(short).toBeGreaterThanOrEqual(240);
        expect(short).toBeLessThanOrEqual(320);
        // The picture covers the window, with nothing of the page around it.
        expect(grid.width * grid.scale).toBeGreaterThanOrEqual(Math.floor(viewport.width * dpr));
        expect(grid.height * grid.scale).toBeGreaterThanOrEqual(Math.floor(viewport.height * dpr));
        const { broken, steps } = await measureGrid(page, grid.scale);
        expect(broken, screen).toBe(0);
        // and it is not really a coarser one
        expect(steps, screen).toBeGreaterThan(grid.width * grid.height * 0.05);
      };
      await toTheCards(page, hands, look);
      await hands.press('A');
      await expect.poll(async () => (await glance(page))?.mode).toBe('PRE_SNAP');
      await look('line-up');
      await hands.press('START');
      await expect.poll(() => heard(page)).toMatch(/Time out/);
      await look('pause');
    });
  });
}
