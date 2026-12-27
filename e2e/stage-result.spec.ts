/**
 * Breaks and results on the new stage for somebody who has only a phone: no keyboard, just the
 * pad on the screen. The picture says which button does what; every one of them has to work.
 */
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { Touch } from './hockey-hands';
import { wordsOnScreen } from './stage-grid';

const PHONES = [
  { name: 'an upright phone', viewport: { width: 390, height: 844 } },
  { name: 'a sideways phone', viewport: { width: 844, height: 390 } },
] as const;

interface Handles {
  __mlf: {
    mode: string;
    quarter: number;
    score: { home: number; away: number };
    session: object;
  };
  __stage: {
    words: { score: string[]; headline: string; prompts: { button: string; text: string }[] };
    match: { phase: string; period: number };
    advance(ticks: number): void;
  };
}

/** What the picture offers right now, like "C PLAY AGAIN". */
const offered = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    (window as unknown as Handles).__stage.words.prompts.map((p) => `${p.button} ${p.text}`),
  );
const headline = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Handles).__stage.words.headline);
const score = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as Handles).__stage.words.score);

/** A finger on a button of the pad. It stays for as long as a real one does: a match that is left
 *  is gone by the time it is lifted. */
async function press(page: Page, name: string): Promise<void> {
  const button = page.getByTestId(`touch-${name}`);
  // Everything a tap needs, without the tap: the button is there, and nothing lies over it.
  await button.tap({ trial: true });
  const { x, y, width, height } = (await button.boundingBox())!;
  const touch = new Touch(await page.context().newCDPSession(page));
  await touch.put(1, { x: x + width / 2, y: y + height / 2 });
  await page.waitForTimeout(120);
  await touch.lift(1);
}

const football = (page: Page) =>
  page.evaluate(() => {
    const { mode, quarter, score } = (window as unknown as Handles).__mlf;
    return { mode, quarter, score: { ...score } };
  });

/** Let the time of a quarter run out while the players stand in the huddle. */
async function runOut(page: Page, quarter: number): Promise<void> {
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect.poll(async () => (await football(page)).mode, { timeout: 15_000 }).toBe('PICK');
  await page.evaluate((q) => {
    const { session } = (window as unknown as Handles).__mlf;
    Object.assign(session, { quarter: q, clock: 0.1, clockRunning: true });
  }, quarter);
}

/** Play hockey on, much faster, until the match is in a phase. */
async function playUntil(page: Page, phase: string): Promise<void> {
  await expect(page.getByTestId('stage')).toBeVisible();
  await page.evaluate((wanted) => {
    const { __stage: stage } = window as unknown as Handles;
    for (let i = 0; i < 60 * 400 && stage.match.phase !== wanted; i++) stage.advance(1);
  }, phase);
}

for (const { name, viewport } of PHONES) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport, deviceScaleFactor: 3, hasTouch: true, isMobile: true });

    test('football: play again and change teams with the pad', async ({ page }) => {
      const errors = trackErrors(page);
      await page.goto('/football/?look=new&home=reapers&away=ghouls');
      for (const [quarter, words] of [
        [1, 'END OF Q1'],
        [2, 'HALF TIME'],
      ] as const) {
        await runOut(page, quarter);
        await expect.poll(() => headline(page)).toBe(words);
      }
      await runOut(page, 4);
      await expect.poll(() => headline(page)).toBe('FINAL');
      await expect.poll(() => offered(page)).toEqual(['C PLAY AGAIN', 'B CHANGE TEAMS']);
      expect(await wordsOnScreen(page)).toBeGreaterThan(0.95);
      await press(page, 'C');
      await expect
        .poll(() => football(page))
        .toEqual({ mode: 'PICK', quarter: 1, score: { home: 0, away: 0 } });

      await runOut(page, 4);
      await expect.poll(() => offered(page)).toContain('B CHANGE TEAMS');
      await press(page, 'B');
      await expect(page).toHaveURL(/\/football\/\?look=new$/);
      await expect(page.getByTestId('setup-screen')).toBeVisible();
      await page.getByTestId('setup-kickoff').tap();
      await expect(page.getByTestId('stage')).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('Monster Bowl: back to the bracket with the pad', async ({ page }) => {
      const errors = trackErrors(page);
      await page.goto('/football/?look=new&mode=bowl&quarter=10&difficulty=easy');
      await page.getByTestId('setup-kickoff').tap();
      await expect(page.getByTestId('bracket-screen')).toBeVisible();
      await page.getByTestId('bracket-primary').tap();
      await runOut(page, 4);
      await expect.poll(() => headline(page)).toBe('FINAL');
      await expect.poll(() => offered(page)).toEqual(['A BACK TO THE BRACKET']);
      expect(await wordsOnScreen(page)).toBeGreaterThan(0.95);
      await press(page, 'A');
      await expect(page.getByTestId('bracket-screen')).toBeVisible();
      await expect(page.getByTestId('stage')).toHaveCount(0);
      await expect(page.getByTestId('bracket-semi-1')).not.toContainText('—');
      expect(errors).toEqual([]);
    });

    test('hockey: pause, skip a break, play again and change teams with the pad', async ({
      page,
    }) => {
      const errors = trackErrors(page);
      await page.goto('/hockey/?look=new&home=reapers&away=ghouls');
      await playUntil(page, 'PLAY');
      await press(page, 'START');
      await expect.poll(() => headline(page)).toBe('PAUSE');
      expect(await offered(page)).toEqual(['START GO ON', 'B CHANGE TEAMS']);
      expect(await wordsOnScreen(page)).toBeGreaterThan(0.95);
      await press(page, 'START');
      await expect.poll(() => headline(page)).not.toBe('PAUSE');

      await playUntil(page, 'PERIOD_END');
      await expect.poll(() => offered(page)).toEqual(['A GO ON']);
      await press(page, 'A');
      const match = () =>
        page.evaluate(() => ({ ...(window as unknown as Handles).__stage.match }));
      await expect.poll(match).toMatchObject({ phase: 'FACEOFF', period: 2 });

      await playUntil(page, 'MATCH_END');
      await expect.poll(() => headline(page)).toMatch(/WIN!$/);
      await expect.poll(() => offered(page)).toEqual(['A PLAY AGAIN', 'B CHANGE TEAMS']);
      expect(await wordsOnScreen(page)).toBeGreaterThan(0.95);
      await press(page, 'A');
      await expect.poll(match).toMatchObject({ phase: 'FACEOFF', period: 1 });

      await playUntil(page, 'MATCH_END');
      await expect.poll(() => offered(page)).toContain('B CHANGE TEAMS');
      await press(page, 'B');
      // Lifting the finger is no answer to the menu, whose FACE OFF lies right under it.
      await expect(page.getByTestId('hockey-overlay')).toBeVisible();
      await expect(page.getByTestId('stage')).toHaveCount(0);
      await page
        .getByTestId('hockey-row-home')
        .getByRole('button', { name: /Nightstalkers/ })
        .tap();
      await page.getByTestId('hockey-faceoff').tap();
      await expect(page.getByTestId('stage')).toBeVisible();
      await expect.poll(() => score(page)).toContain('STALKERS 0');
      expect(errors).toEqual([]);
    });
  });
}
