import { type Page } from '@playwright/test';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { trackErrors } from './errors';
import { screenshotDir } from './screenshot-path';

/**
 * Phone acceptance for ML-NEXT scope 6: no horizontal overflow at 390px and a
 * genuine pick → snap → whistle driven only by real taps on the on-screen pad.
 * `window.__mlf` is read for assertions only — never used to call play(), snap(),
 * throwTo() or otherwise mutate the game.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** Read-only snapshot; cast locally to avoid colliding with other specs' global Window augmentation. */
const state = (page: Page): Promise<{ mode: string; phase: string; down: number }> =>
  page.evaluate(() => {
    const h = (window as unknown as { __mlf?: { mode?: string; phase?: string; down?: number } })
      .__mlf;
    return { mode: h?.mode ?? '', phase: h?.phase ?? '', down: h?.down ?? 1 };
  });

async function noOverflow(page: Page, width = 390): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(metrics.scrollWidth, `document scrollWidth at ${width}px viewport`).toBeLessThanOrEqual(
    width,
  );
  expect(metrics.clientWidth).toBeLessThanOrEqual(width);
}

/**
 * The forfeit warning is the only notice before an automatic loss. Measure the
 * live row the same way the other phone tests measure on-screen copy: a nonzero
 * box is not enough when it can be clipped or buried under the thumb pad.
 */
async function warningGeometry(page: Page, team: 'home' | 'away' = 'home') {
  return page.evaluate((which) => {
    const row = document.querySelector(`[data-testid="skulls-${which}"]`);
    const label = row?.querySelector('.gsn-skulls__warning') as HTMLElement | null;
    if (!row || !label) return null;
    const b = row.getBoundingClientRect();
    const covered = [...document.querySelectorAll('.gsn-touch-btn')].some((button) => {
      const t = button.getBoundingClientRect();
      return b.left < t.right && t.left < b.right && b.top < t.bottom && t.top < b.bottom;
    });
    const skulls = [...row.querySelectorAll('.gsn-skull')].map((el) => {
      const k = el.getBoundingClientRect();
      return k.width > 0 && k.height > 0;
    });
    return {
      font: parseFloat(getComputedStyle(label).fontSize),
      visible: getComputedStyle(row).display !== 'none' && b.height > 0,
      inside: b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth,
      clipped: row.scrollWidth > row.clientWidth + 1,
      covered,
      skulls,
      width: b.width,
    };
  }, team);
}

function expectReadableWarning(geometry: NonNullable<Awaited<ReturnType<typeof warningGeometry>>>) {
  expect(geometry.visible, 'forfeit row has a rendered box').toBe(true);
  expect(geometry.font, 'forfeit warning text').toBeGreaterThanOrEqual(12);
  expect(geometry.inside, 'forfeit row inside viewport').toBe(true);
  expect(geometry.clipped, 'forfeit row clipped').toBe(false);
  expect(geometry.covered, 'forfeit row covered by thumb pad').toBe(false);
}

async function tapControl(page: Page, control: string): Promise<void> {
  const button = page.getByTestId(`touch-${control}`);
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box, `touch-${control} hit target`).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await button.tap();
  await page.waitForTimeout(40); // one input poll after the pointer release
}

test('390px pages do not overflow horizontally', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('gsn-chrome')).toBeVisible();
  await noOverflow(page);

  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test('front-door CTA buttons are thumb-sized and readable', async ({ page }) => {
  await page.goto('/');
  for (const id of ['card-football', 'card-hockey']) {
    const cta = page.getByTestId(id);
    await expect(cta).toBeVisible();
    const box = (await cta.boundingBox())!;
    expect(box.height, `${id} tap target`).toBeGreaterThanOrEqual(44);
    const font = await cta.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(font, `${id} text`).toBeGreaterThanOrEqual(12);
  }
  // Hub toolbar controls share the same coarse-pointer floor as in-match chrome.
  const crt = page.locator('.gsn-toolbar .gsn-btn').first();
  await expect(crt).toBeVisible();
  expect((await crt.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(
    await crt.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(12);

  // The one-casualty-left warning must stay legible in portrait in-match: drive
  // the real three-casualty setup and measure the live label (not an inactive
  // one, which can pass while the whole skull row is display:none).
  await page.goto('/football/?quarter=120&casualties=3');
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  const warning = page.locator('[data-testid="skulls-home"] .gsn-skulls__warning');
  await expect(warning).toHaveText('1 MORE = FORFEIT');
  await expect(warning).toBeVisible();
  expectReadableWarning((await warningGeometry(page))!);
});

test('forfeit warning stays visible on compact portrait phones', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 540 },
    { width: 320, height: 568 },
    { width: 320, height: 480 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/football/?quarter=120&casualties=3');
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    const warning = page.locator('[data-testid="skulls-home"] .gsn-skulls__warning');
    await expect(warning).toBeVisible();
    expectReadableWarning((await warningGeometry(page))!);
    await noOverflow(page, viewport.width);
  }
});

test('forfeit warning stays visible on compact landscapes', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/football/?quarter=120&casualties=3');
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  const warning = page.locator('[data-testid="skulls-home"] .gsn-skulls__warning');
  await expect(warning).toBeVisible();
  expectReadableWarning((await warningGeometry(page))!);
  await noOverflow(page, 844);
});

test('the casualty counter is on screen at quiet downs on compact phones', async ({ page }) => {
  // Hiding the skull row unless the warning fires means a player never learns
  // the forfeit rule exists (CARNAGE_LIMIT casualties = automatic loss). The
  // counter itself must always be on screen; only the pill is threshold-only.
  for (const viewport of [
    { width: 390, height: 540 },
    { width: 320, height: 568 },
    { width: 320, height: 480 },
    { width: 844, height: 390 },
    { width: 750, height: 342 },
    { width: 667, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/football/?quarter=120&casualties=0');
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    for (const team of ['home', 'away'] as const) {
      const geometry = await warningGeometry(page, team);
      expect(geometry, `${team} skull row exists`).not.toBeNull();
      expect(geometry!.visible, `${team} counter has a rendered box`).toBe(true);
      expect(geometry!.width, `${team} counter has a real width`).toBeGreaterThan(10);
      expect(geometry!.skulls, `${team} skull pips are drawn`).toEqual([true, true, true, true]);
      expect(geometry!.inside, `${team} counter inside viewport`).toBe(true);
      expect(geometry!.clipped, `${team} counter clipped`).toBe(false);
      expect(geometry!.covered, `${team} counter covered by thumb pad`).toBe(false);
      // At quiet downs the threshold pill itself stays hidden.
      await expect(
        page.locator(`[data-testid="skulls-${team}"] .gsn-skulls__warning`),
      ).toBeHidden();
    }
    await noOverflow(page, viewport.width);
  }
});

test('tap-only drive: pick a play, snap and reach the whistle', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('huddle-overlay')).toBeVisible();
  await expect.poll(async () => (await state(page)).mode).toBe('PICK');

  // Committed capture: huddle + scorebug + on-screen pad at 390x844.
  await page.screenshot({ path: join(screenshotDir, 'mlnext-phone-390.png') });

  // A = call the run card. Real touch pointer events feed InputManager.setTouch,
  // exactly like the keyboard path — no __mlf writes.
  await tapControl(page, 'A');
  await expect(page.getByTestId('huddle-overlay')).toBeHidden();
  await expect.poll(async () => (await state(page)).mode).toBe('PRE_SNAP');

  // C = snap.
  await tapControl(page, 'C');
  await expect.poll(async () => (await state(page)).mode).toBe('LIVE');

  // Steer with the d-pad, then let the down conclude on its own. BANNER is an
  // expected transient (2.2 s) that can stretch under parallel CI load, so wait
  // it out explicitly instead of treating it as a stuck mode.
  await tapControl(page, 'right');
  await expect.poll(async () => (await state(page)).mode, { timeout: 20_000 }).not.toBe('BANNER');
  await expect
    .poll(async () => (await state(page)).mode, { timeout: 20_000 })
    .toMatch(/^(PICK|PRE_SNAP)$/);
  expect((await state(page)).down).toBeGreaterThanOrEqual(1);
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test('scorebug stacks by team and huddle/control text is not clipped', async ({ page }) => {
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('huddle-overlay')).toBeVisible();

  const layout = await page.evaluate(() => {
    const scorebug = document.querySelector('.gsn-scorebug')!;
    const teams = scorebug.querySelectorAll('.gsn-scorebug__team');
    const scores = scorebug.querySelectorAll('.gsn-scorebug__score');
    const center = scorebug.querySelector('.gsn-scorebug__center')!;
    const box = (el: Element) => el.getBoundingClientRect();
    const prompt = document.querySelector('.gsn-control-bar__prompt') as HTMLElement;
    const cards = [...document.querySelectorAll('.gsn-huddle__card')] as HTMLElement[];
    return {
      display: getComputedStyle(scorebug).display,
      homeRowDelta: Math.abs(box(teams[0]!).top - box(scores[0]!).top),
      awayRowDelta: Math.abs(box(teams[1]!).top - box(scores[1]!).top),
      centerBelowHome: box(center).top >= box(teams[0]!).bottom - 2,
      homeScoreRight: box(scores[0]!).left >= box(teams[0]!).right - 2,
      awayScoreLeft: box(scores[1]!).right <= box(teams[1]!).left + 2,
      promptClipped: prompt.scrollWidth > prompt.clientWidth + 1,
      cardClipped: cards.some((card) => card.scrollWidth > card.clientWidth + 1),
    };
  });

  expect(layout.display).toBe('grid');
  expect(layout.homeRowDelta).toBeLessThan(20);
  expect(layout.awayRowDelta).toBeLessThan(20);
  expect(layout.centerBelowHome).toBe(true);
  expect(layout.homeScoreRight).toBe(true);
  expect(layout.awayScoreLeft).toBe(true);
  expect(layout.promptClipped).toBe(false);
  expect(layout.cardClipped).toBe(false);
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false });

  test('touch overlay is hidden when a pointer is available', async ({ page }) => {
    await page.goto('/football/');
    await expect(page.locator('#game canvas')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toBeHidden();
  });
});

/** Read live layout facts used by both portrait and landscape acceptance tests. */
async function liveLayout(page: Page) {
  return page.evaluate(() => {
    const rect = (selector: string): DOMRect | null =>
      document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const prompt = document.querySelector('.gsn-control-bar__prompt') as HTMLElement | null;
    const onboard = document.querySelector('.gsn-onboard-prompt') as HTMLElement | null;
    const canvas = document.querySelector('#game canvas') as HTMLCanvasElement | null;
    const pad = document.querySelector('[data-testid="touch-controls"]') as HTMLElement | null;
    const style = (el: Element | null): CSSStyleDeclaration | null =>
      el ? getComputedStyle(el) : null;
    return {
      live: document.body.classList.contains('gsn-match-live'),
      scrollWidth: document.documentElement.scrollWidth,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      canvas: canvas
        ? {
            top: rect('#game canvas')!.top,
            height: rect('#game canvas')!.height,
            ratio: canvas.clientWidth / canvas.clientHeight,
          }
        : null,
      padTop: pad ? rect('[data-testid="touch-controls"]')!.top : null,
      contentBottom: (() => {
        const bottomOf = (selector: string): number => {
          const el = document.querySelector(selector) as HTMLElement | null;
          if (!el || getComputedStyle(el).display === 'none') return 0;
          return el.getBoundingClientRect().bottom;
        };
        return Math.max(bottomOf('.gsn-control-bar'), bottomOf('#huddle:not([hidden])'));
      })(),
      controlBarText: prompt?.textContent ?? '',
      promptVisible: prompt ? style(prompt)!.display !== 'none' : false,
      onboardDisplay: onboard ? style(onboard)!.display : 'missing',
      scorebugDisplay: style(document.querySelector('.gsn-scorebug'))?.display ?? '',
      difficultyDisplay: style(document.querySelector('.gsn-scorebug__difficulty'))?.display ?? '',
    };
  });
}

async function assertLiveLayout(page: Page, width: number, height: number): Promise<void> {
  const layout = await liveLayout(page);
  expect(layout.live, 'body.gsn-match-live').toBe(true);
  expect(layout.scrollWidth, 'no horizontal overflow').toBeLessThanOrEqual(width);
  // Touch-only viewport: exactly one instruction bar, no WASD keyboard legend.
  expect(layout.onboardDisplay, 'duplicate onboarding prompt hidden').toBe('none');
  expect(layout.promptVisible, 'single control bar visible').toBe(true);
  expect(layout.controlBarText).not.toContain('WASD');
  expect(layout.controlBarText).not.toContain('[A=J]');
  expect(layout.controlBarText).toContain('[A]');

  // Scorebug keeps its accessible grid/elements but the difficulty badge is hidden.
  expect(layout.scorebugDisplay).toBe('grid');
  expect(layout.difficultyDisplay).toBe('none');

  // Canvas is a crisp 16:9 field and dominates the viewport; the pad sits close
  // beneath it (no 200px blank gap) and everything fits inside the screen.
  expect(layout.canvas).not.toBeNull();
  expect(layout.canvas!.ratio).toBeCloseTo(16 / 9, 1);
  expect(layout.canvas!.height).toBeGreaterThan(height * (height > width ? 0.19 : 0.6));
  expect(layout.padTop).not.toBeNull();
  const gap = layout.padTop! - layout.contentBottom;
  expect(gap, 'blank gap between last content and touch pad').toBeLessThan(90);
  expect(layout.canvas!.top + layout.canvas!.height).toBeLessThanOrEqual(height);
}

test('portrait live play: compact chrome, no duplicated prompt, prominent field', async ({
  page,
}) => {
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  await assertLiveLayout(page, 390, 844);
  await page.screenshot({ path: join(screenshotDir, 'mla-polish-3-portrait-live-390x844.png') });
});

test.describe('landscape live', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('landscape live play: zero overflow, 16:9 field, edge-anchored pad', async ({ page }) => {
    await page.goto('/football/');
    await expect(page.locator('#game canvas')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    await assertLiveLayout(page, 844, 390);
    await page.screenshot({ path: join(screenshotDir, 'mla-polish-3-landscape-live-844x390.png') });
  });

  test('narrow landscape (667x390) clamps the field inside the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 390 });
    await page.goto('/football/');
    await expect(page.locator('#game canvas')).toBeVisible();
    await assertLiveLayout(page, 667, 390);
  });
});

/** On-screen box of `selector`, plus how much of the thumb controls it covers. */
const placed = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el || !el.innerText.trim() || getComputedStyle(el).display === 'none') return null;
    const b = el.getBoundingClientRect();
    const covered = [...document.querySelectorAll('.gsn-touch-btn')].some((button) => {
      const t = button.getBoundingClientRect();
      return b.left < t.right && t.left < b.right && b.top < t.bottom && t.top < b.bottom;
    });
    return {
      width: b.width,
      text: el.innerText,
      font: parseFloat(getComputedStyle(el).fontSize),
      inside: b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth,
      clipped: el.scrollWidth > el.clientWidth + 1,
      covered,
    };
  }, selector);

const readable = { inside: true, clipped: false, covered: false };

test.describe('small landscape phone (750x342)', () => {
  test.use({ viewport: { width: 750, height: 342 }, hasTouch: true, isMobile: true });

  test('every step says what to press, and the play result is on screen', async ({ page }) => {
    await page.goto('/football/');
    await expect(page.locator('#game canvas')).toBeVisible();
    const bar = '.gsn-control-bar';
    await expect.poll(async () => (await state(page)).mode).toBe('PICK');
    await expect.poll(() => placed(page, bar)).toMatchObject(readable);
    expect((await placed(page, bar))!.text).toContain('Call the play');

    await tapControl(page, 'A');
    await expect.poll(async () => (await state(page)).mode).toBe('PRE_SNAP');
    await expect.poll(async () => (await placed(page, bar))?.text).toContain('[C] Hike');
    expect(await placed(page, bar)).toMatchObject(readable);
    await page.screenshot({ path: 'test-results/landscape-presnap-750x342.png' });

    await tapControl(page, 'C');
    await expect.poll(async () => (await placed(page, bar))?.text).toContain('D-Pad run');
    expect(await placed(page, bar)).toMatchObject(readable);

    const banner = '#banner > .gsn-banner--kinetic';
    await expect.poll(() => placed(page, banner), { timeout: 15_000 }).not.toBeNull();
    await page.waitForTimeout(300); // let the entrance animation settle
    const result = await placed(page, banner);
    expect(result).toMatchObject(readable);
    expect(result!.font).toBeGreaterThanOrEqual(12);
    // Assert the real showBanner -> bannerKindForText -> buildBroadcastBanner
    // path renders both headline and detail nodes. Exact copy is covered by
    // matchOutcome.test.ts, which forces each result shape deterministically;
    // e2e cannot force a seeded outcome here.
    const rendered = page.locator(banner);
    await expect(rendered.locator('.gsn-banner__head')).not.toBeEmpty();
    await expect(rendered.locator('.gsn-banner__body')).not.toBeEmpty();
    await page.screenshot({ path: 'test-results/landscape-result-750x342.png' });
  });
});

for (const size of [
  { width: 320, height: 480 },
  { width: 320, height: 568 },
]) {
  test.describe(`small phone held upright (${size.width}x${size.height})`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    /** Boxes of `selectors` that share pixels with `selector`. */
    const covers = (page: Page, selector: string, selectors: string[]) =>
      page.evaluate(
        ([sel, others]) => {
          const a = document.querySelector(sel)!.getBoundingClientRect();
          return others.filter((other) =>
            [...document.querySelectorAll(other)].some((el) => {
              const b = el.getBoundingClientRect();
              return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            }),
          );
        },
        [selector, selectors] as const,
      );

    test('instructions and the result get a full-width line above the pad', async ({ page }) => {
      await page.goto('/football/');
      await expect(page.locator('#game canvas')).toBeVisible();
      await expect.poll(async () => (await state(page)).mode).toBe('PICK');
      await noOverflow(page, size.width);

      // Every thumb button is on the screen, and nothing sits on top of the play cards.
      for (const control of ['up', 'left', 'right', 'down', 'A', 'B', 'C', 'START']) {
        const box = (await page.getByTestId(`touch-${control}`).boundingBox())!;
        expect(box.x, control).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, control).toBeLessThanOrEqual(size.width);
        expect(box.y + box.height, control).toBeLessThanOrEqual(size.height);
      }
      const bar = '.gsn-control-bar';
      await expect.poll(() => placed(page, bar)).toMatchObject(readable);
      expect((await placed(page, bar))!.text).toContain('Call the play');
      expect(await covers(page, bar, ['.gsn-huddle__card'])).toEqual([]);
      const cards = await page.evaluate(() => {
        const panel = document.querySelector('#huddle')!.getBoundingClientRect();
        return [...document.querySelectorAll('#huddle .gsn-huddle__card')].map((el) => {
          const b = el.getBoundingClientRect();
          return b.top >= panel.top && b.bottom <= panel.bottom;
        });
      });
      expect(cards, 'all three play cards show without scrolling').toEqual([true, true, true]);

      await tapControl(page, 'A');
      await expect.poll(async () => (await placed(page, bar))?.text).toContain('[C] Hike');
      const instruction = (await placed(page, bar))!;
      expect(instruction).toMatchObject(readable);
      expect(instruction.width, 'not a 16px sliver').toBeGreaterThan(200);
      expect(instruction.font).toBeGreaterThanOrEqual(12);
      expect(
        await covers(page, '#game canvas', [bar, '#scorebug', '.gsn-touch-btn']),
        'the field is clear',
      ).toEqual([]);

      await tapControl(page, 'C');
      const banner = '#banner > .gsn-banner--kinetic';
      await expect.poll(() => placed(page, banner), { timeout: 15_000 }).not.toBeNull();
      await page.waitForTimeout(300); // let the entrance animation settle
      const result = (await placed(page, banner))!;
      expect(result).toMatchObject(readable);
      expect(result.width, 'not a 16px sliver').toBeGreaterThan(120);
      expect(result.font).toBeGreaterThanOrEqual(12);
      await noOverflow(page, size.width);
      await page.screenshot({
        path: `test-results/upright-result-${size.width}x${size.height}.png`,
      });
    });
  });
}
