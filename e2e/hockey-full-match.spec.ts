import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { trackErrors } from './errors';
import { advance, hockeyState, playOut, skateUp, skipFaceoff, waitForMatch } from './hockey-page';
import { screenshotDir } from './screenshot-path';

/**
 * A whole hockey match from the front door and back, once per way of playing:
 * keyboard only on a laptop, touch only on a phone held upright and sideways.
 * (The controller-only run lives in hockey-gamepad.spec.ts.)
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

  for (const key of ['KeyQ', 'Space', 'KeyE', 'ShiftLeft', 'Space']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(60);
  }
  await playOut(page);
  await expect(overlay(page)).toHaveAttribute('data-screen', 'results');
  const result = await page.evaluate(() =>
    (
      window as unknown as { __mlh: { matchResult(): { winner: string | null } } }
    ).__mlh.matchResult(),
  );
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
  await page.keyboard.press('KeyP');
  await expect(overlay(page)).toHaveAttribute('data-screen', 'pause');
  while ((await page.locator(':focus').getAttribute('data-testid')) !== 'hockey-pause-hub')
    await page.keyboard.press('KeyS');
  expect(errors).toEqual([]);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('card-hockey')).toBeVisible();
});

for (const phone of [
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-landscape', width: 844, height: 390 },
]) {
  test(`front door to results by touch on a phone (${phone.name})`, async ({ browser }) => {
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
    for (const id of ['pad-switch', 'pad-shoot', 'pad-pass', 'pad-check']) {
      await page.getByTestId(id).tap();
      await page.waitForTimeout(60);
    }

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
  const canvas = (await page.locator('#game canvas').boundingBox())!;
  const middle = async (testId: string, id: number) => {
    const box = (await page.getByTestId(testId).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, id };
  };
  const steer = { x: canvas.x + canvas.width / 2, y: canvas.y + 8, id: 1 };
  const shoot = await middle('pad-shoot', 2);
  const turbo = await middle('pad-turbo', 3);
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: 'touchStart' | 'touchEnd', touchPoints: (typeof steer)[]) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await page.waitForTimeout(80);
  };
  const steering = async () => (await hockeyState(page)).controlled.steer !== null;

  await touch('touchStart', [steer]);
  expect(await steering()).toBe(true);
  await touch('touchStart', [steer, shoot]);
  expect(await steering(), 'while SHOOT is down').toBe(true);
  // One finger leaves: CDP takes that as a touchEnd naming only the finger that left.
  await touch('touchEnd', [shoot]);
  expect(await steering(), 'after SHOOT was let go').toBe(true);
  await touch('touchEnd', [steer]);
  expect(await steering(), 'after the steering finger left').toBe(false);

  // Holding TURBO first must leave a finger for the ice.
  await touch('touchStart', [turbo]);
  await expect(page.getByTestId('pad-turbo')).toHaveAttribute('data-pressed', 'true');
  await touch('touchStart', [turbo, steer]);
  expect(await steering(), 'with TURBO held first').toBe(true);
  await touch('touchEnd', [turbo]);
  expect(await steering(), 'after TURBO was let go').toBe(true);
  await page.context().close();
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
    h.advance(120);
  });
  expect((await hockeyState(page)).phase).toBe('PERIOD_END');
  await page.keyboard.press('Space');
  // The break still has about nine seconds to run, so only a skip gets here this fast.
  await expect.poll(async () => (await hockeyState(page)).period, { timeout: 3000 }).toBe(2);
});

test('rematches do not pile up listeners or leave the old match on the page', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __keydowns: number };
    w.__keydowns = 0;
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    window.addEventListener = ((type: string, ...rest: unknown[]) => {
      if (type === 'keydown') w.__keydowns += 1;
      return (add as (...a: unknown[]) => void)(type, ...rest);
    }) as typeof window.addEventListener;
    window.removeEventListener = ((type: string, ...rest: unknown[]) => {
      if (type === 'keydown') w.__keydowns -= 1;
      return (remove as (...a: unknown[]) => void)(type, ...rest);
    }) as typeof window.removeEventListener;
  });
  await page.goto('/hockey/?seed=666');
  await waitForMatch(page);
  const count = () =>
    page.evaluate(() => (window as unknown as { __keydowns: Set<unknown> }).__keydowns.size);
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
  for (let i = 0; i < 3; i++) await rematch();
  await expect(page.locator('#game canvas')).toHaveCount(1);
  expect(await count()).toBe(settled);
  // A script still holding the last match's handle reads it without a crash.
  const stale = await page.evaluate(() => {
    const h = (window as unknown as { __previous: { state(): { puckRadiusPx: number } } })
      .__previous;
    return h.state().puckRadiusPx;
  });
  expect(Number.isFinite(stale)).toBe(true);
});
