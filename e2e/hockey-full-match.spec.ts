import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { trackErrors } from './errors';
import {
  expectEveryOrderToWork,
  onKeyboard,
  onTouchScreen,
  playTheFirstPeriod,
  withinTries,
} from './hockey-hands';
import {
  advance,
  drift,
  hockeyState,
  holdTheClock,
  playOut,
  skateUp,
  skipFaceoff,
  waitForMatch,
  type HockeyWindow,
} from './hockey-page';
import { screenshotDir } from './screenshot-path';

/**
 * A whole hockey match from the front door and back, once per way of playing:
 * keyboard only on a laptop, touch only on a phone held upright and sideways.
 * (The controller-only run lives in hockey-gamepad.spec.ts.) In each of them
 * every order is checked for what it does, and then a whole first period is
 * played with those controls; only the clock runs faster.
 *
 * Captures go to the gitignored test-results/ dir so a run never dirties the
 * tree; set E2E_SCREENSHOT_DIR to refresh the committed copies on purpose.
 */
const EVIDENCE = process.env.E2E_SCREENSHOT_DIR
  ? join(screenshotDir, 'hockey-full-match')
  : join(process.cwd(), 'test-results', 'hockey-full-match');
mkdirSync(EVIDENCE, { recursive: true });

const shot = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`) });
const overlay = (page: Page) => page.getByTestId('hockey-overlay');

async function openPhone(browser: Browser, width: number, height: number): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  return context.newPage();
}

/** All of How to Play is on screen: on a phone nothing would say that there is more below. */
async function expectWholeHowTo(page: Page): Promise<void> {
  const hidden = await page
    .getByTestId('hockey-howto')
    .evaluate(({ parentElement: body }) => body!.scrollHeight - body!.clientHeight);
  expect(hidden, 'pixels of How to Play below the fold').toBeLessThanOrEqual(0);
}

/** The control is completely on screen, big enough for a thumb and not under anything. */
async function expectTappable(page: Page, testId: string, minHeight = 32): Promise<void> {
  const target = page.getByTestId(testId);
  await expect(target).toBeVisible();
  const info = await target.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      top: r.top,
      left: r.left,
      bottom: r.bottom,
      right: r.right,
      height: r.height,
      hit: hit !== null && (hit === node || node.contains(hit)),
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  });
  expect(info.top, `${testId} top`).toBeGreaterThanOrEqual(0);
  expect(info.left, `${testId} left`).toBeGreaterThanOrEqual(0);
  expect(info.bottom, `${testId} bottom`).toBeLessThanOrEqual(info.vh + 0.5);
  expect(info.right, `${testId} right`).toBeLessThanOrEqual(info.vw + 0.5);
  expect(info.height, `${testId} height`).toBeGreaterThanOrEqual(minHeight);
  expect(info.hit, `${testId} is not covered`).toBe(true);
}

test('front door to results by keyboard on desktop', async ({ page }) => {
  // No mouse and no touch anywhere in this test.
  test.setTimeout(180_000);
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  // Settled, so leaving the front door does not cancel its own images.
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('card-hockey')).toHaveText('Play Hockey');
  await page.getByTestId('card-hockey').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/hockey\/$/);
  await expect(overlay(page)).toHaveAttribute('data-screen', 'setup');
  // The cursor starts on the selected team, so Enter cannot change it by accident.
  await expect(page.locator(':focus')).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'desktop-setup');

  // Pick another home team, then open and leave How to Play.
  await page.keyboard.press('KeyD');
  await expect(overlay(page)).not.toHaveAttribute('data-home', 'nightstalkers');
  for (const row of ['away', 'cpu', 'players', 'howto']) {
    await page.keyboard.press('KeyS');
    await expect(overlay(page)).toHaveAttribute('data-active-row', row);
  }
  await page.keyboard.press('Space');
  await expect(overlay(page)).toHaveAttribute('data-screen', 'howto');
  await expectWholeHowTo(page);
  await shot(page, 'desktop-howto');
  await page.keyboard.press('Space');
  await expect(overlay(page)).toHaveAttribute('data-screen', 'setup');
  while ((await overlay(page).getAttribute('data-active-row')) !== 'faceoff')
    await page.keyboard.press('KeyS');
  await page.keyboard.press('Space');
  await expect(overlay(page)).toBeHidden();
  await expect(page.getByTestId('scorebug')).toContainText('P1');
  await expect(page.getByTestId('scorebug')).not.toContainText('Q1');

  // The rink has the keyboard straight away.
  await skipFaceoff(page);
  expect((await hockeyState(page)).rinkFocused).toBe(true);
  expect(await skateUp(page)).toBeGreaterThan(0.5);
  await shot(page, 'desktop-play');

  // Pause with P: the clock stops. Resume from the menu with Space.
  await page.keyboard.press('KeyP');
  await expect(overlay(page)).toHaveAttribute('data-screen', 'pause');
  const frozen = (await hockeyState(page)).clock;
  await page.waitForTimeout(400);
  expect((await hockeyState(page)).clock).toBe(frozen);
  await shot(page, 'desktop-pause');
  await page.keyboard.press('Space');
  await expect(overlay(page)).toBeHidden();
  // The keyboard goes back to the skater without a click on the rink.
  expect((await hockeyState(page)).rinkFocused).toBe(true);
  // Same again with P for both, and with Escape for the way out.
  for (const out of ['KeyP', 'Escape']) {
    await page.keyboard.press('KeyP');
    await expect(overlay(page)).toHaveAttribute('data-screen', 'pause');
    await page.keyboard.press(out);
    await expect(overlay(page)).toBeHidden();
    expect((await hockeyState(page)).rinkFocused, `rink focus after ${out}`).toBe(true);
  }

  const hands = onKeyboard(page);
  await expectEveryOrderToWork(page, hands);

  // Start over from the pause menu and play that match.
  const chooseFromPause = async (button: string): Promise<void> => {
    await page.keyboard.press('KeyP');
    await expect(overlay(page)).toHaveAttribute('data-screen', 'pause');
    while ((await page.locator(':focus').getAttribute('data-testid')) !== button)
      await page.keyboard.press('KeyS');
  };
  await chooseFromPause('hockey-pause-restart');
  await page.keyboard.press('Space');
  await expect(overlay(page)).toBeHidden();
  await playTheFirstPeriod(page, hands);
  await playOut(page);
  await expect(overlay(page)).toHaveAttribute('data-screen', 'results');
  const result = await page.evaluate(() => (window as HockeyWindow).__mlh!.matchResult());
  expect(result.winner).not.toBeNull();
  await expect(page.getByTestId('hockey-result')).toContainText(/ WIN!/);
  await shot(page, 'desktop-results');

  // A key still being mashed at the horn must not start the next match...
  await page.keyboard.press('Space');
  await expect(overlay(page)).toHaveAttribute('data-screen', 'results');
  // ...a deliberate one does, and it is a fresh match with a live keyboard.
  await page.waitForTimeout(800);
  await page.keyboard.press('Space');
  await expect(overlay(page)).toBeHidden();
  await waitForMatch(page);
  expect((await hockeyState(page)).score).toEqual({ home: 0, away: 0 });
  await skipFaceoff(page);
  expect(await skateUp(page)).toBeGreaterThan(0.5);

  // Pause, walk down to ARCADE HUB and leave.
  await chooseFromPause('hockey-pause-hub');
  expect(errors).toEqual([]);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('card-hockey')).toBeVisible();
});

for (const phone of [
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-landscape', width: 844, height: 390 },
]) {
  test(`front door to results by touch on a phone (${phone.name})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await openPhone(browser, phone.width, phone.height);
    const errors = trackErrors(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('card-hockey').tap();
    await expect(overlay(page)).toHaveAttribute('data-screen', 'setup');
    await shot(page, `${phone.name}-setup`);
    // Starting a match, the instructions and the way back never need a scroll.
    for (const id of ['hockey-faceoff', 'hockey-howto-open', 'hockey-setup-hub'])
      await expectTappable(page, id, 40);
    await page.getByTestId('hockey-row-cpu').getByRole('button', { name: 'Easy' }).tap();
    await page.getByTestId('hockey-howto-open').tap();
    await expect(page.getByTestId('hockey-howto')).toBeVisible();
    await expectTappable(page, 'hockey-howto-back', 40);
    await expectWholeHowTo(page);
    await shot(page, `${phone.name}-howto`);
    await page.getByTestId('hockey-howto-back').tap();
    await page.getByTestId('hockey-faceoff').tap();
    await expect(overlay(page)).toBeHidden();
    await skipFaceoff(page);

    // Every order is on screen, and so is Pause: a phone has no P key.
    for (const id of ['pad-switch', 'pad-pass', 'pad-check', 'pad-turbo', 'pad-shoot'])
      await expectTappable(page, id, 40);
    await expectTappable(page, 'hockey-pause', 28);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(page, `${phone.name}-play`);

    // A finger on the ice: the skater goes where it points, and stops when it is lifted.
    const hands = await onTouchScreen(page);
    for (const way of [
      { x: 0, y: -1 },
      { x: 0, y: 1 },
    ])
      await withinTries(async () => {
        await hands.skate(way);
        expect((await drift(page)).y * way.y, 'the skater follows the finger').toBeGreaterThan(1);
      });
    await withinTries(async () => {
      await hands.skate({ x: 0, y: 0 });
      await advance(page, 40);
      expect(Math.abs((await drift(page)).y), 'and stands without one').toBeLessThan(0.5);
    });
    await expectEveryOrderToWork(page, hands);

    await page.getByTestId('hockey-pause').tap();
    await expect(overlay(page)).toHaveAttribute('data-screen', 'pause');
    const frozen = (await hockeyState(page)).clock;
    await page.waitForTimeout(300);
    expect((await hockeyState(page)).clock).toBe(frozen);
    for (const id of ['hockey-resume', 'hockey-pause-restart', 'hockey-pause-hub'])
      await expectTappable(page, id, 40);
    await shot(page, `${phone.name}-pause`);
    await page.getByTestId('hockey-resume').tap();
    await expect(overlay(page)).toBeHidden();

    // Start over from the pause menu and play that match.
    await page.getByTestId('hockey-pause').tap();
    await page.getByTestId('hockey-pause-restart').tap();
    await expect(overlay(page)).toBeHidden();
    await playTheFirstPeriod(page, hands);
    await playOut(page);
    await expect(overlay(page)).toHaveAttribute('data-screen', 'results');
    for (const id of ['hockey-play-again', 'hockey-change-setup', 'hockey-results-hub'])
      await expectTappable(page, id, 40);
    await shot(page, `${phone.name}-results`);
    await page.getByTestId('hockey-play-again').tap();
    await expect(overlay(page)).toBeHidden();
    await waitForMatch(page);
    await playOut(page);
    await expect(overlay(page)).toHaveAttribute('data-screen', 'results');
    expect(errors).toEqual([]);
    await page.getByTestId('hockey-results-hub').tap();
    await expect(page.getByTestId('card-hockey')).toBeVisible();
    await page.context().close();
  });
}

test('one finger steers while another works the order pads, in either order', async ({
  browser,
}) => {
  const page = await openPhone(browser, 390, 844);
  await page.goto('/hockey/?seed=666');
  await skipFaceoff(page);
  await holdTheClock(page);
  const { touch } = await onTouchScreen(page);
  const canvas = (await page.locator('#game canvas').boundingBox())!;
  const middle = canvas.x + canvas.width / 2;
  const top = { x: middle, y: canvas.y + 6 };
  const pad = async (testId: string) => {
    const box = (await page.getByTestId(testId).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const [shoot, turbo] = [await pad('pad-shoot'), await pad('pad-turbo')];
  /** Feet up the ice in 6 ticks. The rink scrolls sideways only, so up stays up. */
  const climb = async (): Promise<number> => -(await drift(page, 6)).y;
  /** All fingers off, and down to the lower boards, so there is always room to climb. */
  const startOver = async (): Promise<void> => {
    for (const finger of [1, 2, 3]) await touch.lift(finger);
    await touch.put(1, { x: middle, y: canvas.y + canvas.height - 6 });
    await advance(page, 250);
    await touch.lift(1);
    await advance(page, 30);
  };

  await withinTries(async () => {
    await startOver();
    await touch.put(1, top);
    await advance(page, 10);
    expect(await climb()).toBeGreaterThan(1);
    await touch.put(2, shoot);
    expect(await climb(), 'while SHOOT is down').toBeGreaterThan(1);
    await touch.lift(2);
    expect(await climb(), 'after SHOOT was let go').toBeGreaterThan(1);
    await touch.lift(1);
    await advance(page, 30);
    expect(Math.abs(await climb()), 'after the steering finger left').toBeLessThan(0.5);
  });

  // Holding TURBO first must leave a finger for the ice.
  await withinTries(async () => {
    await startOver();
    await touch.put(3, turbo);
    await expect(page.getByTestId('pad-turbo')).toHaveAttribute('data-pressed', 'true');
    await touch.put(1, top);
    await advance(page, 10);
    const fast = await climb();
    expect(fast, 'with TURBO held first').toBeGreaterThan(2.5);
    await touch.lift(3);
    await advance(page, 10);
    const slow = await climb();
    expect(slow, 'after TURBO was let go').toBeGreaterThan(1);
    expect(slow).toBeLessThan(fast - 0.5);
  });
  await page.context().close();
});

test('one press is one order, and turbo lasts while anything holds it', async ({ page }) => {
  await page.setViewportSize({ width: 880, height: 768 });
  await page.goto('/hockey/?seed=666');
  await skipFaceoff(page);
  await holdTheClock(page);
  await page.locator('#game').focus();

  // A key that repeats while it is held: Playwright marks every further `down` as a repeat.
  const others = async (): Promise<string> => {
    for (let i = 0; i < 400; i++) {
      const { phase, puck, controlled } = await hockeyState(page);
      if (phase === 'PLAY' && !puck.carrier?.startsWith('home')) return controlled.id;
      await advance(page, 5);
    }
    throw new Error('the other team never had the puck');
  };
  await withinTries(async () => {
    const before = await others();
    await page.keyboard.down('KeyQ');
    await advance(page, 1);
    const after = await hockeyState(page);
    // Five more switches would never come full circle, neither with three skaters nor with two.
    for (let i = 0; i < 5; i++) {
      await page.keyboard.down('KeyQ');
      await advance(page, 1);
    }
    const later = await hockeyState(page);
    await page.keyboard.up('KeyQ');
    // Only a stretch in which my team never got the puck says anything about Q.
    expect(`${after.puck.carrier} ${later.puck.carrier}`).not.toContain('home');
    expect(after.controlled.id).not.toBe(before);
    expect(later.controlled.id).toBe(after.controlled.id);
  });

  /** Feet per second, measured over 6 ticks. */
  const speed = async (): Promise<number> => {
    const { x, y } = await drift(page, 6);
    return Math.hypot(x, y) * 10;
  };
  const pad = (await page.getByTestId('pad-turbo').boundingBox())!;
  await page.mouse.move(pad.x + 10, pad.y + 10);
  await withinTries(async () => {
    for (const key of ['ArrowUp', 'ShiftLeft']) await page.keyboard.up(key);
    await page.mouse.up();
    // Down to the lower boards, so there is room for all of it on the way up.
    await page.keyboard.down('ArrowDown');
    await advance(page, 250);
    await page.keyboard.up('ArrowDown');

    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ShiftLeft');
    await page.mouse.down();
    await advance(page, 12);
    expect(await speed()).toBeGreaterThan(28);
    await page.mouse.up();
    await advance(page, 12);
    expect(await speed(), 'Shift is still down').toBeGreaterThan(28);
    await page.mouse.down();
    await page.keyboard.up('ShiftLeft');
    await advance(page, 12);
    expect(await speed(), 'TURBO is still down').toBeGreaterThan(28);
    await page.mouse.up();
    await advance(page, 20);
    // Still skating, so the way was free: it is the turbo that ended.
    expect(await speed(), 'nobody holds it').toBeGreaterThan(10);
    expect(await speed(), 'nobody holds it').toBeLessThan(25);
  });
});

test('clicking an order pad keeps the keyboard on the rink', async ({ page }) => {
  await page.setViewportSize({ width: 880, height: 768 });
  await page.goto('/hockey/?seed=666');
  await skipFaceoff(page);
  await page.locator('#game').focus();
  await page.keyboard.down('ArrowUp');
  await page.getByTestId('pad-shoot').click();
  expect((await hockeyState(page)).rinkFocused).toBe(true);
  await page.keyboard.up('ArrowUp');
});

test('two players each drive their own team on one keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/hockey/');
  await page.getByTestId('hockey-row-players').getByRole('button', { name: '2 Players' }).click();
  await page.getByTestId('hockey-faceoff').click();
  await expect(page.getByTestId('control-bar')).toContainText('P2');
  await skipFaceoff(page);
  const start = (await hockeyState(page)).humans;
  expect(start.map((h) => h.team)).toEqual(['home', 'away']);

  expect(await skateUp(page, 'KeyW', 0)).toBeGreaterThan(0.5);
  expect(await skateUp(page, 'ArrowUp', 1)).toBeGreaterThan(0.5);
  await shot(page, 'desktop-two-players');
});

test('?players=2 starts a two-player match', async ({ page }) => {
  await page.goto('/hockey/?players=2');
  await waitForMatch(page);
  expect((await hockeyState(page)).humans).toHaveLength(2);
});

const SETUP_KEY = 'monster-league:hockey-setup:v1';

test('a match link plays its own match and leaves the saved choices alone', async ({ page }) => {
  await page.goto('/hockey/');
  await page.getByTestId('hockey-row-cpu').getByRole('button', { name: 'Nasty' }).click();
  await page.getByTestId('hockey-row-players').getByRole('button', { name: '2 Players' }).click();
  await page.getByTestId('hockey-faceoff').click();
  await waitForMatch(page);
  const saved = () => page.evaluate((key) => localStorage.getItem(key), SETUP_KEY);
  const mine = await saved();
  expect(mine).toContain('nasty');
  for (const link of ['?seed=5', '?home=reapers&away=deadskins&cpu=normal']) {
    await page.goto(`/hockey/${link}`);
    await waitForMatch(page);
    expect(await saved(), link).toBe(mine);
  }
});

test('the score bar shows the teams of the match, the results the match that was played', async ({
  page,
}) => {
  await page.goto('/hockey/');
  const bar = page.getByTestId('scorebug');
  await expect(bar).toContainText(/nightstalkers/i);
  await page
    .getByTestId('hockey-row-home')
    .getByRole('button', { name: /Reapers/ })
    .click();
  await page
    .getByTestId('hockey-row-away')
    .getByRole('button', { name: /Stiffs/ })
    .click();
  // Setup speaks the full name in the button's accessible name, never the retired one.
  const awayTile = page.getByTestId('hockey-row-away').getByRole('button', { name: /Stiffs/ });
  await expect(awayTile).toHaveAccessibleName(/Fester Valley Stiffs/);
  await expect(awayTile).toHaveAccessibleName(/^(?!.*deadskin)/i);
  await page.getByTestId('hockey-faceoff').click();
  await waitForMatch(page);
  // Read once, and during the opening face-off: score and clock are still what they were behind
  // the setup screen. An assertion that waits would see the running clock repaint the bar.
  const { phase, clock, shown } = await page.evaluate(() => {
    const state = (window as HockeyWindow).__mlh!.state();
    const shown = document.querySelector('[data-testid="scorebug"]')!.textContent;
    return { phase: state.phase, clock: state.clock, shown };
  });
  expect({ phase, clock }).toEqual({ phase: 'FACEOFF', clock: 60 });
  expect(shown).toMatch(/reapers/i);
  expect(shown).toContain('FESTER VALLEY STIFFS');
  expect(shown).not.toMatch(/nightstalkers|ghouls/i);

  await playOut(page);
  await expect(overlay(page)).toHaveAttribute('data-screen', 'results');
  const results = () => page.locator('.gsn-hockey-overlay__panel').innerText();
  const played = await results();
  expect(played).toMatch(/YOU (WIN|LOSE)/);
  // The results name the team that was played, by its full name, never the old one.
  expect(played).toContain('Fester Valley Stiffs');
  expect(played).not.toMatch(/deadskin/i);
  await page.getByTestId('hockey-change-setup').click();
  await page.getByTestId('hockey-row-players').getByRole('button', { name: '2 Players' }).click();
  await page
    .getByTestId('hockey-row-home')
    .getByRole('button', { name: /Ghouls/ })
    .click();
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toHaveAttribute('data-screen', 'results');
  expect(await results()).toBe(played);
});

test('a returning player is asked again, with the last choices kept', async ({ page }) => {
  await page.goto('/hockey/');
  await page.getByTestId('hockey-row-cpu').getByRole('button', { name: 'Nasty' }).click();
  await page.getByTestId('hockey-faceoff').click();
  await waitForMatch(page);
  await page.reload();
  await expect(overlay(page)).toHaveAttribute('data-screen', 'setup');
  await expect(overlay(page)).toHaveAttribute('data-cpu', 'nasty');
});

test('a rematch deals new dice, unless the URL fixes the seed', async ({ page }) => {
  const seeds = async (): Promise<number[]> => {
    const first = (await hockeyState(page)).seed;
    await page.keyboard.press('KeyP');
    await page.getByTestId('hockey-pause-restart').click();
    await waitForMatch(page);
    return [first, (await hockeyState(page)).seed];
  };
  await page.goto('/hockey/');
  await page.getByTestId('hockey-faceoff').click();
  await waitForMatch(page);
  const free = await seeds();
  expect(free[1]).not.toBe(free[0]);
  await page.goto('/hockey/?seed=42');
  await waitForMatch(page);
  expect(await seeds()).toEqual([42, 42]);
});

test('SHOOT skips the wait between periods', async ({ page }) => {
  await page.goto('/hockey/?seed=666');
  await waitForMatch(page);
  await page.locator('#game').focus();
  await page.evaluate(() => {
    const h = (
      window as unknown as { __mlh: { state(): { phase: string }; advance(n: number): void } }
    ).__mlh;
    for (let i = 0; i < 20_000 && h.state().phase !== 'PERIOD_END'; i++) h.advance(1);
    // Past the short guard that ignores a shot already on its way at the horn.
    h.advance(130);
  });
  expect((await hockeyState(page)).phase).toBe('PERIOD_END');
  await page.keyboard.press('Space');
  // The break still has about nine seconds to run, so only a skip gets here this fast.
  await expect.poll(async () => (await hockeyState(page)).period, { timeout: 3000 }).toBe(2);
});

/** Counts the listeners alive on everything that outlives a match, by target and type. */
async function countListeners(page: Page): Promise<() => Promise<Record<string, number>>> {
  await page.addInitScript(() => {
    const live = new Map<string, Set<string>>();
    const ids = new WeakMap<object, number>();
    let next = 0;
    const id = (thing: object): number => {
      if (!ids.has(thing)) ids.set(thing, ++next);
      return ids.get(thing)!;
    };
    const nameOf = (target: EventTarget): string | null => {
      if (target === window) return 'window';
      if (target === document) return 'document';
      if (target instanceof MediaQueryList) return `media ${target.media}`;
      if (target instanceof Element) return target.id === 'game' ? 'rink' : null;
      return target === window.visualViewport ? 'visualViewport' : null;
    };
    const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype;
    type Options = boolean | AddEventListenerOptions | undefined;
    const slot = (target: EventTarget, type: string, listener: object, options: Options) => {
      const capture = typeof options === 'object' ? Boolean(options.capture) : Boolean(options);
      const name = nameOf(target);
      if (name === null) return null;
      const list = live.get(`${name} ${type}`) ?? new Set<string>();
      live.set(`${name} ${type}`, list);
      return { list, key: `${id(target)}/${id(listener)}/${capture}`, capture };
    };
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      const target = this ?? window;
      const mine = listener && slot(target, type, listener, options);
      if (mine) {
        mine.list.add(mine.key);
        const done = (): void => void mine.list.delete(mine.key);
        if (typeof options === 'object' && options.once)
          add.call(target, type, done, { once: true, capture: mine.capture });
        if (typeof options === 'object') options.signal?.addEventListener('abort', done);
      }
      return add.call(target, type, listener, options);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      const target = this ?? window;
      const theirs = listener && slot(target, type, listener, options);
      if (theirs) theirs.list.delete(theirs.key);
      return remove.call(target, type, listener, options);
    };
    (window as unknown as { __listeners: unknown }).__listeners = () =>
      Object.fromEntries([...live].filter(([, l]) => l.size).map(([name, l]) => [name, l.size]));
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { __listeners: () => Record<string, number> }).__listeners(),
    );
}

test('rematches do not pile up listeners or leave the old match on the page', async ({ page }) => {
  const count = await countListeners(page);
  await page.goto('/hockey/?seed=666');
  await waitForMatch(page);
  const rematch = async (): Promise<void> => {
    await page.evaluate(() => {
      const w = window as unknown as { __mlh: unknown; __previous: unknown };
      w.__previous = w.__mlh;
    });
    await page.getByTestId('hockey-pause').click();
    await page.getByTestId('hockey-pause-restart').click();
    await expect(overlay(page)).toBeHidden();
    await page.waitForFunction(() => {
      const w = window as unknown as { __mlh?: unknown; __previous: unknown };
      return w.__mlh !== undefined && w.__mlh !== w.__previous;
    });
    await advance(page, 1);
  };
  // The first click also retires the page's one-time audio unlock listener.
  await rematch();
  const settled = await count();
  // The scene's own listeners are among the counted ones...
  expect(settled).toMatchObject({
    'window keydown': expect.any(Number),
    'rink focusout': 1,
    'media (prefers-reduced-motion: reduce) change': 1,
  });
  const rematches = 3;
  for (let i = 0; i < rematches; i++) await rematch();
  await expect(page.locator('#game canvas')).toHaveCount(1);
  // Phaser itself leaves one behind per game (core/VisibilityHandler.js); not one more may stay.
  const phasers = 'document visibilitychange';
  const expected = { ...settled, [phasers]: settled[phasers]! + rematches };
  expect(await count()).toEqual(expected);
  // ...and one that a match forgot would show: this is the way the old one got lost.
  await page.evaluate(() => {
    const motion = () => matchMedia('(prefers-reduced-motion: reduce)');
    const forgotten = (): void => {};
    motion().addEventListener('change', forgotten);
    motion().removeEventListener('change', forgotten);
  });
  expect(await count()).not.toEqual(expected);
  // A script still holding the last match's handle reads it without a crash.
  const stale = await page.evaluate(() => {
    const h = (window as unknown as { __previous: { state(): { puckRadiusPx: number } } })
      .__previous;
    return h.state().puckRadiusPx;
  });
  expect(Number.isFinite(stale)).toBe(true);
});
