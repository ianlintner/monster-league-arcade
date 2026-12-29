/**
 * When the new look does not come, the ordinary one takes over. It has to be the same match, with
 * the player on the same side, on a page where nothing of the new look is left. It stays for all
 * matches after that one, too.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { Touch } from './hockey-hands';
import { choosing, heard, onKeys } from './stage-hands';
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
/** The slice of football's debug handle that is read here. */
type FootballWindow = Window & {
  __mlf?: { setup(): object; mode: string; session: { score: { home: number } } };
};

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

test('hockey: a restart after a failure does not try the new look again', async ({ page }) => {
  // The page never fetches a style sheet that failed a second time: the new look would come up bare.
  const sheet = '**/stagePage*.css';
  await page.route(sheet, (route) => route.abort());
  await page.goto('/hockey/?look=new&humans=away');
  await page.getByTestId('hockey-faceoff').click();
  await ordinaryLook(page);
  await skipFaceoff(page);
  await page.unroute(sheet);

  await page.getByTestId('hockey-pause').click();
  await page.getByTestId('hockey-pause-restart').click();
  await skipFaceoff(page);
  expect((await hockeyState(page)).humans.map(({ team }) => team)).toEqual(['away']);
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('stage')).toHaveCount(0);
});

test('football: the teams chosen since are the ones that go on', async ({ page }) => {
  // The ghouls have no characters yet, so a match against them fetches none until new teams come.
  await page.route('**/assets/characters/zombie-lineman*', (route) => route.abort());
  await page.goto('/football/?look=new&home=reapers&away=ghouls');
  const hands = onKeys(page);
  await expect.poll(choosing(page), { timeout: 20_000 }).toBe(true);
  await hands.press('START');
  await expect.poll(() => heard(page)).toMatch(/Time out/);
  await expect(async () => {
    await hands.steer('down');
    await page.waitForTimeout(60);
    await hands.steer();
    expect(await heard(page)).toMatch(/New teams, /);
  }).toPass();
  await hands.press('A');
  await expect.poll(() => heard(page)).toMatch(/^Pick your team: Boneyard Reapers/);
  await hands.press('A');
  await expect.poll(() => heard(page)).toMatch(/^Pick a rival: Fester Valley Stiffs/);
  await hands.press('A');
  await ordinaryLook(page);
  const match = () => page.evaluate(() => (window as FootballWindow).__mlf?.setup());
  await expect.poll(match).toMatchObject({ home: 'reapers', away: 'deadskins' });
});

test('football: a Monster Bowl goes on in the ordinary look after a failure', async ({ page }) => {
  test.setTimeout(60_000);
  const picture = '**/assets/stage/props.png';
  const mode = () => page.evaluate(() => (window as FootballWindow).__mlf?.mode);
  await page.route(picture, (route) => route.abort());
  await page.goto('/football/?look=new&mode=bowl&difficulty=easy');
  await page.getByTestId('setup-kickoff').click();
  await page.getByTestId('bracket-primary').click();
  await ordinaryLook(page);
  await page.unroute(picture);

  // A touchdown ahead when the time runs out.
  await expect.poll(mode, { timeout: 15_000 }).toBe('PICK');
  await page.evaluate(() => {
    const { session } = (window as FootballWindow).__mlf!;
    session.score.home = 7;
    Object.assign(session, { quarter: 4, clock: 0.1, clockRunning: true });
  });
  await page.getByTestId('back-to-bracket').click();
  const mine = page.getByTestId('bracket-semi-1').locator('[data-you="true"]');
  await expect(mine.locator('.gsn-bracket__score')).toHaveText('7');

  await page.getByTestId('bracket-primary').click();
  await expect.poll(mode, { timeout: 15_000 }).toBe('PICK');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('stage')).toHaveCount(0);
});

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
    const { __mlf: football, __mlh: hockey } = window as HockeyWindow & FootballWindow;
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
          // Impatient: this thumb lies where the stick will be while the picture goes away.
          const { height } = page.viewportSize()!;
          await finger.put(1, { x: 70, y: height - 70 });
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
