/**
 * When the new look does not come, the ordinary one takes over. It has to be the same match, with
 * the player on the same side, on a page where nothing of the new look is left.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { Touch } from './hockey-hands';
import {
  drift,
  hockeyState,
  holdTheClock,
  playOut,
  skateUp,
  skipFaceoff,
  type HockeyWindow,
} from './hockey-page';

type Failure = 'fails' | 'never comes';

/** Hold back a picture that the new look waits for. The answer is how to end the waiting. */
async function holdPicture(page: Page, failure: Failure): Promise<() => Promise<void>> {
  const picture = '**/assets/stage/props.png';
  if (failure === 'never comes') {
    await page.route(picture, () => {});
    await page.clock.install();
    return () => page.clock.fastForward(31_000);
  }
  let lose = (): void => {};
  const lost = new Promise<void>((done) => (lose = done));
  await page.route(picture, async (route) => {
    await lost;
    await route.abort();
  });
  return async () => lose();
}

const loading = (page: Page): Promise<void> =>
  expect(page.getByText('LOADING', { exact: true })).toBeVisible();
async function ordinaryLook(page: Page): Promise<void> {
  await expect(page.getByTestId('look-notice')).toBeVisible();
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('stage')).toHaveCount(0);
}

for (const failure of ['fails', 'never comes'] as const) {
  test(`hockey: who plays for the away team still does when a file ${failure}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const giveUp = await holdPicture(page, failure);
    await page.goto('/hockey/?look=new&humans=away');
    await page.getByTestId('hockey-faceoff').click();
    await loading(page);
    await giveUp();
    await ordinaryLook(page);

    await skipFaceoff(page);
    expect((await hockeyState(page)).humans.map(({ team }) => team)).toEqual(['away']);
    // FACE OFF gave them the keyboard, here as well: it moves the skater of their team.
    expect(await skateUp(page)).toBeGreaterThan(0.5);
    await playOut(page);
    const winner = await page.evaluate(() => (window as HockeyWindow).__mlh!.matchResult().winner);
    await expect(page.locator('.gsn-hockey-overlay__title')).toHaveText(
      winner === 'away' ? 'YOU WIN!' : 'YOU LOSE',
    );
    await page.getByTestId('hockey-change-setup').click();
    await expect(page.getByTestId('hockey-row-away').locator('small')).toHaveText('You');
    await expect(page.getByTestId('hockey-row-home').locator('small')).toHaveText('Computer');
  });
}

const PARTS = [
  '.gsn-chrome',
  '.gsn-toolbar',
  '#scorebug',
  '#game',
  '#game canvas',
  '.gsn-control-bar',
  '.gsn-touch-pads',
  '.gsn-touch-controls',
];

/** The match and the page around it, as far as a look can have a hand in them. */
const whatIsThere = (page: Page) =>
  page.evaluate((parts) => {
    const { __mlf: football, __mlh: hockey } = window as HockeyWindow & {
      __mlf?: { setup(): object; mode: string };
    };
    const rink = hockey?.state();
    const place = (selector: string): string => {
      const part = document.querySelector(selector);
      if (!part?.checkVisibility()) return 'not there';
      const { x, y, width, height } = part.getBoundingClientRect();
      return [x, y, width, height].map(Math.round).join(' ');
    };
    return {
      football: football && { setup: football.setup(), mode: football.mode },
      hockey: rink && {
        seed: rink.seed,
        teams: rink.humans.map(({ team }) => team),
        hasTheKeys: rink.rinkFocused,
      },
      marks: [...document.body.classList].sort(),
      height: document.documentElement.scrollHeight,
      places: parts.map((part) => `${part}: ${place(part)}`),
    };
  }, PARTS);

/** The same, once the match runs and nothing on the page moves any more. */
async function settled(page: Page): ReturnType<typeof whatIsThere> {
  let seen = await whatIsThere(page);
  await expect
    .poll(
      async () => {
        const before = JSON.stringify(seen);
        seen = await whatIsThere(page);
        const runs = seen.hockey !== undefined || seen.football?.mode === 'PICK';
        return runs && JSON.stringify(seen) === before;
      },
      { intervals: [300], timeout: 20_000 },
    )
    .toBe(true);
  return seen;
}

const phone = { deviceScaleFactor: 3, hasTouch: true, isMobile: true };
const DEVICES = [
  { name: 'a laptop', use: { viewport: { width: 1366, height: 768 } } },
  { name: 'a laptop to touch', use: { viewport: { width: 1366, height: 768 }, hasTouch: true } },
  { name: 'an upright phone', use: { viewport: { width: 390, height: 844 }, ...phone } },
  { name: 'a sideways phone', use: { viewport: { width: 844, height: 390 }, ...phone } },
];

for (const { name, use } of DEVICES) {
  test.describe(`on ${name}`, () => {
    test.use(use);
    const touches = 'hasTouch' in use;

    // Nothing in these addresses is what a match has by itself.
    for (const { sport, address } of [
      {
        sport: 'football',
        address:
          '/football/?home=ghouls&away=reapers&arena=ectoplasm-swamp&players=2&difficulty=nasty',
      },
      { sport: 'hockey', address: '/hockey/?home=reapers&away=ghouls&players=2&cpu=nasty&seed=7' },
    ]) {
      test(`${sport}: match and page are those of the ordinary look`, async ({ page }) => {
        test.setTimeout(60_000);
        /** What a page hears when a finger touches the glass, wherever that is. */
        const touchIt = async (): Promise<void> => {
          if (touches) await page.evaluate(() => window.dispatchEvent(new Event('touchstart')));
        };
        await page.goto(address);
        await touchIt();
        const ordinary = await settled(page);

        const giveUp = await holdPicture(page, 'fails');
        await page.goto(`${address}&look=new`);
        await loading(page);
        await touchIt();
        const finger = new Touch(await page.context().newCDPSession(page));
        const holds = touches && sport === 'hockey';
        if (holds) {
          // Impatient: this thumb is on the pad while the pad goes away.
          const { x, y, width, height } = (await page.getByTestId('touch-left').boundingBox())!;
          await finger.put(1, { x: x + width / 2, y: y + height / 2 });
        }
        await giveUp();
        await ordinaryLook(page);
        await expect.poll(() => whatIsThere(page)).toEqual(ordinary);

        if (holds) {
          await skipFaceoff(page);
          await holdTheClock(page);
          expect(Math.abs((await drift(page)).x), 'nobody steers').toBeLessThan(0.5);
          await finger.lift(1);
        }
      });
    }
  });
}
