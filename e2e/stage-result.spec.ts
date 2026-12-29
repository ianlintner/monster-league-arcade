/**
 * Breaks and results in the new look for somebody who has only a phone: no keyboard, just fingers on
 * the glass. They go where the picture shows a button, and every one of them has to work.
 */
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { pictureOnScreen } from './stage-grid';
import { drawnAt, glance, heard, onGlass } from './stage-hands';

const PHONES = [
  { name: 'an upright phone', viewport: { width: 390, height: 844 } },
  { name: 'a sideways phone', viewport: { width: 844, height: 390 } },
] as const;

interface Handles {
  __mlf: { session: object };
  __stage: { match: { phase: string; period: number }; advance(ticks: number): void };
}

/** Wait for words. A banner is gone after a second and a half. */
const says = (page: Page, words: RegExp): Promise<void> =>
  expect.poll(() => heard(page), { intervals: [100], timeout: 15_000 }).toMatch(words);
/** The final numbers have counted up. From here on nothing moves, and all of it can be seen. */
async function wholePicture(page: Page): Promise<void> {
  await expect.poll(() => drawnAt(page, 'A'), { timeout: 15_000 }).not.toBeNull();
  expect(await pictureOnScreen(page)).toBeGreaterThan(0.95);
}
const cards = (page: Page): Promise<void> =>
  expect.poll(async () => (await glance(page))?.choosing, { timeout: 15_000 }).toBe(true);

/** Let the time of a quarter run out while the players stand in the huddle. */
async function runOut(page: Page, quarter: number): Promise<void> {
  await expect(page.getByTestId('stage')).toBeVisible();
  await cards(page);
  await page.evaluate((q) => {
    const { session } = (window as unknown as Handles).__mlf;
    Object.assign(session, { quarter: q, clock: 0.1, clockRunning: true });
  }, quarter);
}

/** Play hockey on, much faster, until the match is in a phase. */
async function advanceTo(page: Page, phase: string): Promise<void> {
  await expect(page.getByTestId('stage')).toBeVisible();
  await page.evaluate((wanted) => {
    const { __stage: stage } = window as unknown as Handles;
    for (let i = 0; i < 60 * 400 && stage.match.phase !== wanted; i++) stage.advance(1);
  }, phase);
}

for (const { name, viewport } of PHONES) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport, deviceScaleFactor: 3, hasTouch: true, isMobile: true });

    test('football: breaks, play again and new teams with a finger', async ({ page }) => {
      const errors = trackErrors(page);
      await page.goto('/football/?look=new&home=reapers&away=ghouls');
      const { tap } = await onGlass(page);
      await runOut(page, 1);
      await says(page, /End of 1st/i);
      await runOut(page, 2);
      await says(page, /Half time/);
      await wholePicture(page);
      await tap('A');
      await runOut(page, 4);
      await says(page, /Final score/);
      await wholePicture(page);
      await tap('A');
      await expect
        .poll(() => glance(page))
        .toMatchObject({ covers: false, quarter: 1, score: { home: 0, away: 0 } });

      await runOut(page, 4);
      await says(page, /Final score/);
      await tap('B');
      await says(page, /^Pick your team/);
      await tap('A');
      await says(page, / against /);
      await tap('A');
      await cards(page);
      expect(errors).toEqual([]);
    });

    test('football: the score is the pause button', async ({ page }) => {
      await page.goto('/football/?look=new&home=reapers&away=deadskins');
      const { tap } = await onGlass(page);
      await cards(page);
      await tap('START');
      await says(page, /Time out/);
      await tap('item:0');
      await expect.poll(() => heard(page)).not.toMatch(/Time out/);
      await cards(page);
    });

    test('Monster Bowl: back to the bracket with a finger', async ({ page }) => {
      const errors = trackErrors(page);
      await page.goto('/football/?look=new&mode=bowl&quarter=10&difficulty=easy');
      await page.getByTestId('setup-kickoff').tap();
      await expect(page.getByTestId('bracket-screen')).toBeVisible();
      await page.getByTestId('bracket-primary').tap();
      const { tap } = await onGlass(page);
      await runOut(page, 4);
      await says(page, /Final score.*back to the bracket/i);
      await wholePicture(page);
      await tap('A');
      await expect(page.getByTestId('bracket-screen')).toBeVisible();
      await expect(page.getByTestId('stage')).toHaveCount(0);
      await expect(page.getByTestId('bracket-semi-1')).not.toContainText('—');
      expect(errors).toEqual([]);
    });

    test('hockey: pause, skip a break, play again and change teams with a finger', async ({
      page,
    }) => {
      const errors = trackErrors(page);
      await page.goto('/hockey/?look=new&home=reapers&away=ghouls');
      await advanceTo(page, 'PLAY');
      const { tap } = await onGlass(page);
      await tap('START');
      await says(page, /Time out/);
      expect(await pictureOnScreen(page)).toBeGreaterThan(0.95);
      await tap('item:0');
      await expect.poll(() => heard(page)).not.toMatch(/Time out/);

      await advanceTo(page, 'PERIOD_END');
      await tap('A');
      const match = () =>
        page.evaluate(() => ({ ...(window as unknown as Handles).__stage.match }));
      await expect.poll(match).toMatchObject({ phase: 'FACEOFF', period: 2 });

      await advanceTo(page, 'MATCH_END');
      await says(page, /Final score/);
      await wholePicture(page);
      await tap('A');
      await expect.poll(match).toMatchObject({ phase: 'FACEOFF', period: 1 });

      await advanceTo(page, 'MATCH_END');
      await says(page, /Final score/);
      await tap('B');
      // Lifting the finger is no answer to the menu, whose FACE OFF lies right under it.
      await expect(page.getByTestId('hockey-overlay')).toBeVisible();
      await expect(page.getByTestId('stage')).toHaveCount(0);
      await page
        .getByTestId('hockey-row-home')
        .getByRole('button', { name: /Nightstalkers/ })
        .tap();
      await page.getByTestId('hockey-faceoff').tap();
      await expect(page.getByTestId('stage')).toBeVisible();
      await says(page, /Nightstalkers 0/);
      expect(errors).toEqual([]);
    });
  });
}
