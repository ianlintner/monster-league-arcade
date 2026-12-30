import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { screenshotDir } from './screenshot-path';
import { trackErrors } from './errors';
import { P1, tap } from './keys';
import { installFakeGamepad, padTap } from './gamepad';

// Real keys only; `window.__mlf` is read for assertions, never to act.
test.use({ viewport: { width: 1280, height: 720 } });

// These specs test the first-run controls card, not the pre-match setup screen.
// Seed only the explicit L2 setup bypass so gameplay boots as before; the
// controls-card key is deliberately left unset.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('mla.football.skipSetup', '1');
  });
});

const mode = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { __mlf: { mode: string } }).__mlf.mode);

async function expectInViewport(page: Page, idOrSelector: string): Promise<void> {
  const locator = idOrSelector.startsWith('.')
    ? page.locator(idOrSelector)
    : page.getByTestId(idOrSelector);
  const box = await locator.boundingBox();
  expect(box, `${idOrSelector} has a box`).not.toBeNull();
  const vp = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);
}

const capture = async (page: Page, name: string): Promise<void> => {
  writeFileSync(join(screenshotDir, name), await page.screenshot());
};

test('first run shows the controls card; any key dismisses it; reload remembers', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.goto('/football/');
  const card = page.getByTestId('controls-card');
  await expect(card).toBeVisible();
  await expectInViewport(page, 'controls-card');
  await expect(card).toContainText('score more than the Stiffs');
  await expect(card).toContainText('forfeit');
  await expect(card).toContainText('right');
  await capture(page, 'ml-pq4-first-run.png');

  // The dismissing key is swallowed: it must not also pick a play.
  await tap(page, P1.A);
  await expect(card).toBeHidden();
  expect(await mode(page)).toBe('PICK');

  await page.reload();
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.locator('.gsn-control-bar__prompt')).toBeVisible();
  await expect(page.getByTestId('controls-card')).toHaveCount(0);

  // `?` (Shift+/) and H reopen it.
  await page.keyboard.press('KeyH');
  await expect(page.getByTestId('controls-card')).toBeVisible();
  await expect(page.getByTestId('controls-card')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('controls-card')).toHaveCount(0);
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByTestId('controls-card')).toBeVisible();
  expect(errors).toEqual([]);
});

test('prompt stays inside the 1280x720 viewport in PICK, PRE_SNAP and LIVE', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/');
  await expect(page.getByTestId('controls-card')).toBeVisible();
  await page.keyboard.press('Space'); // dismiss the first-run card
  await expect(page.getByTestId('controls-card')).toBeHidden();
  await expect.poll(() => mode(page)).toBe('PICK');

  const prompt = page.locator('.gsn-control-bar__prompt');
  await expectInViewport(page, '.gsn-control-bar__prompt');
  await expect(prompt).toContainText('Call the play');
  await capture(page, 'ml-pq4-pick-prompt.png');

  await tap(page, P1.A);
  await expect.poll(() => mode(page)).toBe('PRE_SNAP');
  await expectInViewport(page, '.gsn-control-bar__prompt');
  await expect(prompt).toContainText('[C=L] Hike');
  await expect(prompt).toContainText('[A=J] Audible');

  await tap(page, P1.C);
  await expect.poll(() => mode(page)).toBe('LIVE');
  await expectInViewport(page, '.gsn-control-bar__prompt');
  await expect(prompt).toContainText('WASD run');
  await page.keyboard.down(P1.right);
  await page.waitForTimeout(300);
  await capture(page, 'ml-pq4-live-prompt.png');
  await page.keyboard.up(P1.right);
  expect(errors).toEqual([]);
});

test('control-bar and prompt text list no input the scene does not handle', async ({ page }) => {
  await page.goto('/football/');
  await expect(page.getByTestId('controls-card')).toBeVisible();
  await page.keyboard.press('Space');
  await expect.poll(() => mode(page)).toBe('PICK');
  const states: { label: string; text: string }[] = [];
  const grab = async (label: string): Promise<void> => {
    states.push({ label, text: await page.locator('.gsn-control-bar__prompt').innerText() });
  };
  await grab('PICK');
  await tap(page, P1.A);
  await expect.poll(() => mode(page)).toBe('PRE_SNAP');
  await grab('PRE_SNAP');
  await tap(page, P1.C);
  await expect.poll(() => mode(page)).toBe('LIVE');
  await grab('LIVE');
  for (const { label, text } of states) {
    expect(text).not.toMatch(/shift(?! defender)/i);
    // Audible is real ONLY in PRE_SNAP (the D1 router). Keep the invariant that
    // no prompt advertises an input the scene ignores: it must appear where it
    // is handled and never in PICK/LIVE, where no key handles it.
    if (label === 'PRE_SNAP') expect(text, `${label}: ${text}`).toMatch(/audible/i);
    else expect(text, `${label}: ${text}`).not.toMatch(/audible/i);
  }
});

test.describe('first run on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  // The first two are the inner cabinet frames on 568×320 and 844×390 phones.
  for (const [width, height] of [
    [553, 251],
    [829, 321],
    [390, 844],
  ] as const) {
    test(`GOT IT stays in reach at ${width}×${height}`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize({ width, height });
      await page.goto('/football/');
      const card = page.getByTestId('controls-card');
      const close = card.getByRole('button', { name: 'GOT IT' });
      await expect(close).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => true));

      // Check before a locator tap has a chance to scroll a hidden button into view.
      const checkClose = async () => {
        await expectInViewport(page, 'controls-close');
        const rect = await close.boundingBox();
        expect(rect!.height).toBeGreaterThanOrEqual(44);
        await expect(close).toBeInViewport({ ratio: 1 });
        expect(
          await close.evaluate((button) => {
            const r = button.getBoundingClientRect();
            return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === button;
          }),
        ).toBe(true);
      };
      await checkClose();
      await expect(card).toHaveAccessibleName('How to play');
      await expect(card.getByRole('listitem')).toHaveCount(6);
      const last = card.getByRole('listitem').last();
      await expect(last).toContainText('Defense');
      await expect(card.getByRole('list')).toBeInViewport({ ratio: 1 });
      await expect(last).toBeInViewport({ ratio: 1 });
      const guide = card.locator('.gsn-controls-card__guide');
      const fits = await guide.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth);
      expect(fits).toBe(true);
      await close.tap();
      await expect(card).toBeHidden();
      await expect(page.getByTestId('touch-controls')).toBeVisible();
      await expect.poll(() => mode(page)).toBe('PICK');
      await page.reload();
      await expect(page.getByTestId('touch-controls')).toBeVisible();
      await expect(card).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test('a short frame cues scrolling until the end of the guide', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/football/');
    const card = page.getByTestId('controls-card');
    const close = page.getByTestId('controls-close');
    const guide = card.locator('.gsn-controls-card__guide');
    await expect(card).toContainText('Tap GOT IT');
    await page.setViewportSize({ width: 390, height: 260 });
    await expect(card).toContainText('Scroll for more');
    await expect(close).toBeInViewport({ ratio: 1 });
    await guide.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(card.getByRole('listitem').last()).toBeInViewport({ ratio: 1 });
    await expect(card).toContainText('Tap GOT IT');
    await expect(close).toBeInViewport({ ratio: 1 });
    await guide.evaluate((el) => el.scrollTo(0, 0));
    await expect(card).toContainText('Scroll for more');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(card).toContainText('Tap GOT IT');
  });
});

for (const [width, height, touch] of [
  [320, 240, false],
  [194, 250, true],
  [480, 240, false],
] as const) {
  test.describe(`wrapped footer at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });

    test('reaching the last line does not move it out of view', async ({ page }) => {
      await page.goto('/football/');
      const card = page.getByTestId('controls-card');
      const guide = card.locator('.gsn-controls-card__guide');
      const hint = card.locator('.gsn-controls-card__dismiss');
      await expect(guide).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await expect(hint).toContainText('Scroll for more', { useInnerText: true });
      const initial = await guide.evaluate((el) => el.clientHeight);
      expect(initial).toBeGreaterThan(0);
      expect(await guide.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await expect(card).toBeInViewport({ ratio: 1 });
      await guide.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await expect(hint).toContainText(touch ? 'Tap GOT IT' : 'Press any key', {
        useInnerText: true,
      });
      const end = await guide.evaluate((el) => ({
        remaining: el.scrollHeight - el.clientHeight - el.scrollTop,
        height: el.clientHeight,
      }));
      expect(end.remaining).toBeLessThanOrEqual(1);
      expect(end.height).toBe(initial);
      await expect(card.getByRole('listitem').last()).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('controls-close')).toBeInViewport({ ratio: 1 });
      await guide.evaluate((el) => el.scrollTo(0, 0));
      await expect(hint).toContainText('Scroll for more', { useInnerText: true });
    });
  });
}

test('a fresh gamepad press dismisses the guide without picking a play', async ({ page }) => {
  const errors = trackErrors(page);
  await installFakeGamepad(page);
  await page.goto('/football/');
  const card = page.getByTestId('controls-card');
  await expect(card).toBeVisible();
  // Hold A across the dismissal and a reopen. There is still only one press.
  const holdA = (held: boolean) =>
    page.evaluate(async (down) => {
      const pad = (
        window as unknown as { __pad: { press(b: string): void; release(b: string): void } }
      ).__pad;
      if (down) pad.press('A');
      else pad.release('A');
      for (let n = 0; n < 6; ++n)
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    }, held);
  await holdA(true);
  await expect(card).toBeHidden();
  expect(await mode(page)).toBe('PICK');
  await page.keyboard.press('KeyH');
  await holdA(true);
  await expect(card).toBeVisible();
  await holdA(false);
  for (const button of ['START', 'B', 'C'] as const) {
    if (button !== 'START') await page.keyboard.press('KeyH');
    await expect(card).toBeVisible();
    await padTap(page, button);
    await expect(card).toBeHidden();
    expect(await mode(page)).toBe('PICK');
  }
  await padTap(page, 'A');
  await expect.poll(() => mode(page)).toBe('PRE_SNAP');
  await padTap(page, 'C');
  await expect.poll(() => mode(page)).toBe('LIVE');
  await page.reload();
  await expect(page.locator('.gsn-control-bar__prompt')).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const button of ['A', 'B', 'C'] as const) {
  test(`closing a reopened guide with ${button} cannot throw a live pass`, async ({ page }) => {
    const errors = trackErrors(page);
    await installFakeGamepad(page);
    await page.goto('/football/');
    const card = page.getByTestId('controls-card');
    await expect(card).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(card).toBeHidden();
    // Quick Slants, snap, open receiver windows. No debug actions or state injection.
    const receiving = () =>
      page.evaluate(
        () => (window as unknown as { __mlf: { windowsOpen: boolean } }).__mlf.windowsOpen,
      );
    await tap(page, P1.C);
    await expect.poll(() => mode(page)).toBe('PRE_SNAP');
    await tap(page, P1.C);
    await expect.poll(() => mode(page)).toBe('LIVE');
    await padTap(page, 'C');
    await expect.poll(receiving).toBe(true);
    await page.keyboard.press('KeyH');
    await expect(card).toBeVisible();
    await padTap(page, button, 110);
    await expect(card).toBeHidden();
    // Observe the release as well as the press. A leaked hold commits on release.
    await page.evaluate(async () => {
      for (let i = 0; i < 4; ++i)
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    });
    expect(await mode(page)).toBe('LIVE');
    expect(await receiving()).toBe(true);
    await padTap(page, button, 110);
    await expect.poll(receiving).toBe(false);
    expect(errors).toEqual([]);
  });
}

for (const [play, key] of [
  ['punt', P1.A],
  ['field goal', P1.B],
] as const) {
  test(`guide dismissal cannot charge or commit a ${play}`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = trackErrors(page);
    await installFakeGamepad(page);
    await page.goto('/football/?quarter=180');
    const card = page.getByTestId('controls-card');
    await expect(card).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(card).toBeHidden();
    // Use ordinary runs to get to special teams. Observe, never mutate the match.
    const homeDown = () =>
      page.evaluate(() => {
        const state = (
          window as unknown as {
            __mlf: { mode: string; possession: string; down: number; phase: string };
          }
        ).__mlf;
        return state.mode === 'PICK' &&
          state.phase === 'HUDDLE_PLAYCALL' &&
          state.possession === 'home'
          ? state.down
          : 0;
      });
    for (let i = 0; i < 20; ++i) {
      await expect.poll(homeDown, { timeout: 60_000 }).toBeGreaterThan(0);
      if ((await homeDown()) >= 4) break;
      await tap(page, P1.A);
      await expect.poll(() => mode(page)).toBe('PRE_SNAP');
      await tap(page, P1.C);
      await expect.poll(() => mode(page), { timeout: 15_000 }).toBe('BANNER');
    }
    expect(await homeDown()).toBe(4);
    await tap(page, key);
    await expect.poll(() => mode(page)).toBe('PRE_SNAP');
    // The snap itself starts the kick meter. Releasing it before H legitimately
    // locks a kick on a fast frame. Open the guide with a real charge in flight,
    // then let go under the guide before dismissing it with a fresh pad press.
    await page.keyboard.down(P1.C);
    await expect.poll(() => mode(page)).toBe('LIVE');
    await page.evaluate(async () => {
      for (let i = 0; i < 6; ++i)
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    });
    await page.keyboard.press('KeyH');
    await expect(card).toBeVisible();
    await page.keyboard.up(P1.C);
    expect(await mode(page)).toBe('LIVE');
    await padTap(page, 'C', 150);
    await expect(card).toBeHidden();
    // A leaked C release commits on the following simulation step.
    await page.evaluate(async () => {
      for (let i = 0; i < 6; ++i)
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    });
    expect(await mode(page)).toBe('LIVE');
    await padTap(page, 'C', 180);
    await expect.poll(() => mode(page)).toBe('BANNER');
    expect(errors).toEqual([]);
  });
}
