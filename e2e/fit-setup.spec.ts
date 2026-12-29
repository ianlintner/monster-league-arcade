import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { screenshotDir } from './screenshot-path';

/**
 * ML-FIT acceptance. Every frame is driven from the front door to the first
 * snap with real taps only: keyboard events are deliberately never sent, and
 * window.__mlf is read for assertions, never to call play()/snap().
 *
 * The point of the frame matrix is that the layout follows the space the panel
 * gets, not a device name: 390x560 and 750x260 are the two punishing cases.
 */
type Frame = { name: string; width: number; height: number; phone: boolean };

const FRAMES: Frame[] = [
  { name: '390x560', width: 390, height: 560, phone: true },
  { name: '390x664', width: 390, height: 664, phone: true },
  { name: '750x260', width: 750, height: 260, phone: true },
  { name: '750x342', width: 750, height: 342, phone: true },
  { name: '1024x640', width: 1024, height: 640, phone: false },
  { name: '1366x768', width: 1366, height: 768, phone: false },
];

const mode = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { __mlf?: { mode?: string } }).__mlf?.mode ?? '');

/** Rect intersection area in CSS pixels; zero means no overlap. Returns null
 *  when either selector is missing so a "pass" from absent elements is impossible. */
async function overlap(page: Page, a: string, b: string): Promise<number | null> {
  return page.evaluate(
    ([selectorA, selectorB]) => {
      const box = (selector: string | undefined): DOMRect | null =>
        selector ? (document.querySelector(selector)?.getBoundingClientRect() ?? null) : null;
      const A = box(selectorA);
      const B = box(selectorB);
      if (!A || !B) return null;
      const w = Math.min(A.right, B.right) - Math.max(A.left, B.left);
      const h = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      return Math.max(0, w) * Math.max(0, h);
    },
    [a, b],
  );
}

/** Visible bounds of a selector, or null when it is absent/hidden. */
async function bounds(
  page: Page,
  selector: string,
): Promise<{ top: number; bottom: number } | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el || getComputedStyle(el).display === 'none') return null;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) return null;
    return { top: b.top, bottom: b.bottom };
  }, selector);
}

/** Assert the actually focused element — not merely the selected tile — is
 *  visible inside the option scroller (or is Kick Off, which sits outside it). */
async function assertActiveTileVisible(page: Page, frame: Frame): Promise<void> {
  const view = await page.evaluate(() => {
    const rows = document.querySelector<HTMLElement>('.gsn-setup__rows');
    const screen = document.querySelector<HTMLElement>('[data-testid="setup-screen"]');
    const empty = {
      offScreen: false,
      focusedOutside: true,
      rowsTop: 0,
      rowsBottom: 0,
      tileTop: 0,
      tileBottom: 0,
    };
    if (!rows || !screen) return empty;
    const focused = document.activeElement as HTMLElement | null;
    if (!focused || !screen.contains(focused))
      return { ...empty, offScreen: true, focusedOutside: true };
    if (focused.matches('[data-testid="setup-kickoff"]')) return empty;
    const r = rows.getBoundingClientRect();
    const t = focused.getBoundingClientRect();
    return {
      offScreen: false,
      focusedOutside: false,
      rowsTop: r.top,
      rowsBottom: r.bottom,
      tileTop: t.top,
      tileBottom: t.bottom,
    };
  });
  expect(view.offScreen, `setup keeps focus inside the dialog at ${frame.name}`).toBe(false);
  if (view.focusedOutside) return; // Kick Off lives outside the scroller.
  expect(view.tileTop, `focused tile top inside scroller at ${frame.name}`).toBeGreaterThanOrEqual(
    view.rowsTop - 1,
  );
  // A tile may be taller than a short frame's scroller; require that its top
  // edge is inside the window with a real visible slice, not full containment.
  expect(view.tileTop, `focused tile not above scroller at ${frame.name}`).toBeLessThan(
    view.rowsBottom,
  );
  expect(view.tileBottom, `focused tile has a visible slice at ${frame.name}`).toBeGreaterThan(
    view.rowsTop,
  );
}

/** The pad must be absent or hidden while a blocking panel owns the frame. */
async function expectPadHidden(page: Page, where: string): Promise<void> {
  const state = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="touch-controls"]');
    if (!el) return 'absent';
    return getComputedStyle(el).display === 'none' ? 'hidden' : 'visible';
  });
  expect(state, `touch pad ${where}`).not.toBe('visible');
}

async function assertFramed(page: Page, frame: Frame): Promise<void> {
  const m = await page.evaluate(() => {
    const kick = document.querySelector<HTMLElement>('[data-testid="setup-kickoff"]')!;
    const rows = document.querySelector<HTMLElement>('.gsn-setup__rows')!;
    const screen = document.querySelector<HTMLElement>('[data-testid="setup-screen"]')!;
    const box = (el: Element): DOMRect => el.getBoundingClientRect();
    const font = (selector: string): number => {
      const el = document.querySelector(selector);
      return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
    };
    return {
      viewport: document.documentElement.clientHeight,
      screenBottom: box(screen).bottom,
      kickBottom: box(kick).bottom,
      kickHeight: box(kick).height,
      rowsScrollable: rows.scrollHeight > rows.clientHeight,
      rowsOverflow: getComputedStyle(rows).overflowY,
      docWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      fonts: {
        name: font('.gsn-setup__tile-name'),
        stats: font('.gsn-setup__tile-stats'),
        label: font('.gsn-setup__label'),
        legend: font('.gsn-setup__legend'),
        hint: font('.gsn-setup__kick small'),
      },
    };
  });
  expect(m.kickBottom, `Kick Off inside ${frame.name}`).toBeLessThanOrEqual(frame.height);
  expect(m.screenBottom, `setup panel inside ${frame.name}`).toBeLessThanOrEqual(frame.height);
  expect(m.rowsOverflow).toBe('auto');
  expect(m.docWidth).toBeLessThanOrEqual(frame.width);
  expect(m.clientWidth).toBeLessThanOrEqual(frame.width);
  if (frame.phone) {
    expect(m.kickHeight).toBeGreaterThanOrEqual(44);
    for (const [key, size] of Object.entries(m.fonts)) {
      if (key === 'legend' && size === 0) continue; // hidden in a 260px-high frame
      expect(size, `${key} >= 12px at ${frame.name}`).toBeGreaterThanOrEqual(12);
    }
    const tileBoxes = await page.evaluate(() =>
      [...document.querySelectorAll('.gsn-setup__tile')].map((tile) => ({
        w: tile.getBoundingClientRect().width,
        h: tile.getBoundingClientRect().height,
      })),
    );
    expect(tileBoxes.length).toBeGreaterThan(0);
    for (const tile of tileBoxes) {
      expect(tile.h).toBeGreaterThanOrEqual(44);
      expect(tile.w).toBeGreaterThanOrEqual(44);
    }
  }
  await assertActiveTileVisible(page, frame);
  // The stat grid must fit every value inside its clipping tile (12px minimum).
  const clippedStats = await page.evaluate(() =>
    [...document.querySelectorAll('.gsn-setup__stat')]
      .filter((stat) => {
        const tile = stat.closest('.gsn-setup__tile')!;
        return stat.getBoundingClientRect().right > tile.getBoundingClientRect().right + 1;
      })
      .map((stat) => stat.textContent),
  );
  expect(clippedStats, `stat values inside tiles at ${frame.name}`).toEqual([]);
  const setupPadOverlap = await overlap(
    page,
    '[data-testid="setup-screen"]',
    '[data-testid="touch-controls"]',
  );
  expect(
    setupPadOverlap === null || setupPadOverlap === 0,
    `setup/pad overlap at ${frame.name}`,
  ).toBe(true);
  // The pad is hidden (or not mounted yet), not merely behind the panel.
  await expectPadHidden(page, `hidden during setup at ${frame.name}`);
}

async function driveFirstSnap(page: Page, frame: Frame): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('card-football')).toBeVisible();
  await page.getByTestId('card-football').tap();
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  await assertFramed(page, frame);
  await page.screenshot({ path: join(screenshotDir, `mlfit-${frame.name}-after-setup.png`) });

  // A real touch selection, so the frame is exercised through its tap path.
  await page.getByTestId('option-home-ghouls').tap();
  await expect(page.getByTestId('option-home-ghouls')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('setup-kickoff').tap();
  await expect(page.getByTestId('setup-screen')).toBeHidden();

  const card = page.getByTestId('controls-card');
  await expect(card).toBeVisible();
  const howtoPadOverlap = await overlap(
    page,
    '[data-testid="controls-card"]',
    '[data-testid="touch-controls"]',
  );
  expect(
    howtoPadOverlap === null || howtoPadOverlap === 0,
    `How to Play/pad overlap at ${frame.name}`,
  ).toBe(true);
  await expectPadHidden(page, `hidden while How to Play is open at ${frame.name}`);
  const cardFits = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="controls-card"]')!.getBoundingClientRect();
    return {
      top: box.top,
      bottom: box.bottom,
      height: document.documentElement.clientHeight,
      font: parseFloat(
        getComputedStyle(document.querySelector('[data-testid="controls-card"]')!).fontSize,
      ),
    };
  });
  expect(cardFits.top).toBeGreaterThanOrEqual(0);
  expect(cardFits.bottom).toBeLessThanOrEqual(cardFits.height);
  expect(cardFits.font).toBeGreaterThanOrEqual(12);
  await page.screenshot({ path: join(screenshotDir, `mlfit-${frame.name}-after-howto.png`) });

  await page.getByTestId('controls-close').tap();
  await expect(card).toBeHidden();
  await expect(page.getByTestId('touch-controls')).toBeVisible();

  // The play-call huddle is open here (mode PICK), not after the snap. Assert
  // its real bounds and overlap with the pad while it is actually visible.
  await expect.poll(() => mode(page)).toBe('PICK');
  const huddle = await bounds(page, '[data-testid="huddle"]');
  expect(huddle, `huddle visible at ${frame.name}`).not.toBeNull();
  expect(huddle!.top, `huddle top inside frame at ${frame.name}`).toBeGreaterThanOrEqual(0);
  expect(huddle!.bottom, `huddle bottom inside frame at ${frame.name}`).toBeLessThanOrEqual(
    frame.height,
  );
  // The host's box alone proves nothing: a promoted host can be clipped to the
  // viewport while its play cards scroll out of sight. Verify the whole huddle
  // content is actually visible, not merely that the box fits the frame.
  const huddleFit = await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('#huddle')!;
    const h = host.getBoundingClientRect();
    const cards = [...document.querySelectorAll<HTMLElement>('#huddle .gsn-huddle__card')]
      .filter((el) => el.getBoundingClientRect().height > 0)
      .map((el) => {
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom };
      });
    return {
      scrollHeight: host.scrollHeight,
      clientHeight: host.clientHeight,
      top: h.top,
      bottom: h.bottom,
      cards,
    };
  });
  expect(
    huddleFit.scrollHeight,
    `huddle needs no internal scroll at ${frame.name}`,
  ).toBeLessThanOrEqual(huddleFit.clientHeight + 1);
  expect(huddleFit.cards.length, `play cards are rendered at ${frame.name}`).toBeGreaterThan(0);
  for (const card of huddleFit.cards) {
    expect(card.top, `play card starts inside huddle at ${frame.name}`).toBeGreaterThanOrEqual(
      huddleFit.top - 1,
    );
    expect(card.bottom, `play card ends inside huddle at ${frame.name}`).toBeLessThanOrEqual(
      huddleFit.bottom + 1,
    );
    expect(card.bottom, `play card inside frame at ${frame.name}`).toBeLessThanOrEqual(
      frame.height,
    );
  }
  expect(
    await overlap(page, '[data-testid="touch-controls"]', '[data-testid="huddle"]'),
    `huddle/pad overlap at ${frame.name}`,
  ).not.toBeNull();
  expect(
    await overlap(page, '[data-testid="touch-controls"]', '[data-testid="huddle"]'),
    `huddle/pad overlap at ${frame.name}`,
  ).toBe(0);
  if (frame.phone) {
    const huddleFonts = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '#huddle .gsn-huddle__formation, #huddle .gsn-huddle__card-name, #huddle .gsn-huddle__card-kind',
        ),
      ]
        .filter((el) => el.getBoundingClientRect().height > 0)
        .map((el) => parseFloat(getComputedStyle(el).fontSize)),
    );
    expect(huddleFonts.length).toBeGreaterThan(0);
    for (const size of huddleFonts)
      expect(size, `huddle text >= 12px at ${frame.name}`).toBeGreaterThanOrEqual(12);
  }
  await page.screenshot({ path: join(screenshotDir, `mlfit-${frame.name}-after-pick.png`) });

  await page.getByTestId('touch-A').tap();
  await expect.poll(() => mode(page)).toBe('PRE_SNAP');
  // While the pre-snap dirty-tricks drawer is actually open, assert its real
  // bounds and that it never covers the HUD or the pad.
  await expectDrawerFits(page, frame);
  await page.screenshot({ path: join(screenshotDir, `mlfit-${frame.name}-after-presnap.png`) });
  await page.getByTestId('touch-C').tap();
  await expect.poll(() => mode(page)).toBe('LIVE');
  expect(await overlap(page, '[data-testid="touch-controls"]', '#huddle')).toBe(0);
  await page.screenshot({ path: join(screenshotDir, `mlfit-${frame.name}-after-live.png`) });
}

/** The pre-snap dirty-tricks drawer is visible during PRE_SNAP; while it is,
 *  it must sit inside the frame and clear the toolbar, scorebug and pad. */
async function expectDrawerFits(page: Page, frame: Frame): Promise<void> {
  const drawer = await bounds(page, '[data-testid="nasty-presnap-drawer"]');
  expect(drawer, `pre-snap drawer visible at ${frame.name}`).not.toBeNull();
  expect(drawer!.top, `drawer top inside frame at ${frame.name}`).toBeGreaterThanOrEqual(0);
  expect(drawer!.bottom, `drawer bottom inside frame at ${frame.name}`).toBeLessThanOrEqual(
    frame.height,
  );
  for (const [label, sel] of [
    ['toolbar', '.gsn-toolbar'],
    ['scorebug', '#scorebug'],
    ['pad', '[data-testid="touch-controls"]'],
  ] as const) {
    const area = await overlap(page, '[data-testid="nasty-presnap-drawer"]', sel);
    expect(area, `drawer/${label} overlap at ${frame.name}`).toBe(0);
  }
  // Its rows are not squeezed out of sight: the inner drawer shows every row
  // at 12px or more (a clipped row would mean the panel lost information).
  const rows = await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('[data-testid="nasty-presnap-drawer"]');
    if (!host || host.getBoundingClientRect().height === 0) return null;
    const list = host.querySelector<HTMLElement>('.gsn-huddle__drawer-list');
    const items = [...host.querySelectorAll<HTMLElement>('.gsn-huddle__drawer-item')];
    return {
      listHeight: list ? list.scrollHeight : 0,
      listClient: list ? list.clientHeight : 0,
      fonts: items.map((el) => parseFloat(getComputedStyle(el).fontSize)),
      count: items.length,
    };
  });
  expect(rows, `drawer rows rendered at ${frame.name}`).not.toBeNull();
  expect(rows!.count, `drawer lists at least one trick at ${frame.name}`).toBeGreaterThan(0);
  for (const size of rows!.fonts) {
    expect(size, `drawer text >= 12px at ${frame.name}`).toBeGreaterThanOrEqual(12);
  }
  if (frame.phone) {
    expect(rows!.listHeight, `drawer rows are not clipped at ${frame.name}`).toBeLessThanOrEqual(
      rows!.listClient + 1,
    );
  }
}

for (const frame of FRAMES.slice(0, 4)) {
  test.describe(`phone frame ${frame.name}`, () => {
    test.use({
      viewport: { width: frame.width, height: frame.height },
      hasTouch: true,
      isMobile: true,
    });
    test('front door to first snap by touch only', async ({ page }) => {
      await driveFirstSnap(page, frame);
    });
  });
}

for (const frame of FRAMES.slice(4)) {
  test.describe(`wide frame ${frame.name}`, () => {
    test.use({ viewport: { width: frame.width, height: frame.height }, hasTouch: true });
    test('front door to first snap by touch only', async ({ page }) => {
      await driveFirstSnap(page, frame);
    });
  });
}

for (const size of [
  { width: 750, height: 260 },
  { width: 750, height: 342 },
]) {
  test(`keyboard focus stays visible in ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/football/');
    await expect(page.getByTestId('setup-screen')).toBeVisible();
    const frame = { ...size, name: `${size.width}x${size.height}`, phone: true };
    await assertActiveTileVisible(page, frame);

    // Walk every row in both directions; the selected tile must stay visible.
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('KeyS');
      await assertActiveTileVisible(page, frame);
    }
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('KeyW');
      await assertActiveTileVisible(page, frame);
    }
    // Cycle options on each row reached by W/S; the selected tile must follow.
    for (let i = 0; i < 5; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        await page.keyboard.press('KeyD');
        await assertActiveTileVisible(page, frame);
      }
      await page.keyboard.press('KeyS');
    }
  });
}

test('keyboard cursor stays visible inside the scrolling option list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 560 });
  await page.goto('/football/');
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('KeyS');
  await expect(page.getByTestId('row-difficulty')).toHaveAttribute('class', /is-active/);
  const view = await page.evaluate(() => {
    const rows = document.querySelector<HTMLElement>('.gsn-setup__rows')!;
    const active = document.querySelector<HTMLElement>('.gsn-setup__row.is-active')!;
    const r = rows.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    return {
      scrollTop: rows.scrollTop,
      rowTop: a.top,
      rowBottom: a.bottom,
      top: r.top,
      bottom: r.bottom,
    };
  });
  expect(view.scrollTop).toBeGreaterThan(0);
  expect(view.rowTop).toBeGreaterThanOrEqual(view.top - 1);
  expect(view.rowBottom).toBeLessThanOrEqual(view.bottom + 1);
});

test.describe('result card on phone frames', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const size of [
    { width: 750, height: 260 },
    { width: 390, height: 560 },
  ]) {
    test(`result card fits and hides the pad at ${size.width}x${size.height}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(size);
      await page.goto('/football/?home=ghouls&away=reapers&quarter=10');
      await expect(page.getByTestId('controls-close')).toBeVisible();
      await page.getByTestId('controls-close').tap();
      // Drive to the final whistle with real key edges; __mlf is read for mode only.
      for (let i = 0; i < 900; i += 1) {
        if (
          await page
            .getByTestId('play-again')
            .isVisible()
            .catch(() => false)
        )
          break;
        const m = await mode(page);
        if (m === 'PICK' || m === 'BANNER') await page.keyboard.press('KeyJ');
        else if (m === 'PRE_SNAP' || m === 'LIVE') await page.keyboard.press('KeyL');
        await page.waitForTimeout(40);
      }
      await expect(page.getByTestId('play-again')).toBeVisible();
      await expectPadHidden(page, `hidden while results are open at ${size.width}x${size.height}`);
      const box = await bounds(page, '.gsn-result');
      expect(box).not.toBeNull();
      expect(box!.top).toBeGreaterThanOrEqual(0);
      expect(box!.bottom).toBeLessThanOrEqual(size.height);
      const fonts = await page.evaluate(() =>
        ['.gsn-result__reason', '.gsn-result__hint'].map((sel) => {
          const el = document.querySelector<HTMLElement>(sel);
          if (!el || !el.getBoundingClientRect().height) return null;
          return parseFloat(getComputedStyle(el).fontSize);
        }),
      );
      for (const font of fonts) {
        if (font === null) continue; // an optional line may be omitted by the scene
        expect(font, `result text >= 12px at ${size.width}x${size.height}`).toBeGreaterThanOrEqual(
          12,
        );
      }
      // Both actions must be inside the card's unscrolled visible area: a card
      // whose only reachable button needs internal scrolling fails acceptance.
      const cardFit = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('.gsn-result')!;
        const c = card.getBoundingClientRect();
        return {
          scrollHeight: card.scrollHeight,
          clientHeight: card.clientHeight,
          buttons: ['.gsn-result__primary', '.gsn-result__change']
            .map((sel) => {
              const el = document.querySelector<HTMLElement>(sel);
              if (!el) return null;
              const b = el.getBoundingClientRect();
              return { top: b.top, bottom: b.bottom, h: b.height };
            })
            .filter((v) => v !== null),
          cardTop: c.top,
          cardBottom: c.bottom,
        };
      });
      expect(cardFit.buttons.length).toBeGreaterThan(0);
      expect(
        cardFit.scrollHeight,
        `result card needs no internal scroll at ${size.width}x${size.height}`,
      ).toBeLessThanOrEqual(cardFit.clientHeight + 1);
      for (const b of cardFit.buttons) {
        expect(
          b!.top,
          `button starts inside the result card at ${size.width}x${size.height}`,
        ).toBeGreaterThanOrEqual(cardFit.cardTop - 1);
        expect(
          b!.bottom,
          `button ends inside the result card at ${size.width}x${size.height}`,
        ).toBeLessThanOrEqual(cardFit.cardBottom + 1);
        expect(
          b!.h,
          `result button tap target >= 44px at ${size.width}x${size.height}`,
        ).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({
        path: join(screenshotDir, `mlfit-${size.width}x${size.height}-after-result.png`),
      });
    });
  }
});

test.describe('desktop mouse/keyboard frames', () => {
  test.use({ hasTouch: false });
  for (const size of [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
  ]) {
    test(`PICK huddle is reachable without touch at ${size.width}x${size.height}`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(size);
      await page.goto('/football/?home=ghouls&away=reapers&quarter=10');
      await expect(page.getByTestId('controls-close')).toBeVisible();
      await page.getByTestId('controls-close').click();
      await expect.poll(() => mode(page)).toBe('PICK');
      // A desktop has no pad to clear, but the field fills the window, so the
      // huddle must be frame-anchored: fully inside the window at scrollY = 0,
      // with every play card visible and no internal scroll. No page scroll
      // may be needed to reach it.
      const fit = await page.evaluate(() => {
        const host = document.querySelector<HTMLElement>('#huddle')!;
        const box = host.getBoundingClientRect();
        const visible = (sel: string) => {
          const el = document.querySelector<HTMLElement>(sel);
          if (!el || el.getBoundingClientRect().height === 0) return null;
          const b = el.getBoundingClientRect();
          return { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
        };
        const cards = [...document.querySelectorAll<HTMLElement>('#huddle .gsn-huddle__card')]
          .filter((el) => el.getBoundingClientRect().height > 0)
          .map((el) => {
            const b = el.getBoundingClientRect();
            return { top: b.top, bottom: b.bottom };
          });
        // The 2P hint must be its own row: it may not overlap any card,
        // formation, or drawer row (the old absolute-positioned hint did).
        const hint = visible('[data-testid="huddle-player"]');
        const overlaps = hint
          ? [
              ...document.querySelectorAll<HTMLElement>(
                '#huddle .gsn-huddle__card, #huddle .gsn-huddle__formations, #huddle .gsn-huddle__drawer',
              ),
            ]
              .filter((el) => el.getBoundingClientRect().height > 0)
              .filter((el) => {
                const b = el.getBoundingClientRect();
                return (
                  b.top < hint.bottom &&
                  b.bottom > hint.top &&
                  b.left < hint.right &&
                  b.right > hint.left
                );
              })
              .map((el) => el.className)
          : [];
        return {
          scrollY,
          position: getComputedStyle(host).position,
          top: box.top,
          bottom: box.bottom,
          scrollHeight: host.scrollHeight,
          clientHeight: host.clientHeight,
          height: document.documentElement.clientHeight,
          cards,
          hint,
          overlaps,
          prompt: visible('.gsn-control-bar__prompt'),
          toolbar: visible('.gsn-toolbar'),
        };
      });
      expect(
        fit.overlaps,
        `2P hint must not overlap huddle contents at ${size.width}x${size.height}`,
      ).toEqual([]);
      if (fit.prompt) {
        expect(
          fit.bottom,
          `huddle clears the pinned prompt at ${size.width}x${size.height}`,
        ).toBeLessThanOrEqual(fit.prompt.top + 1);
      }
      if (fit.toolbar) {
        expect(
          fit.top,
          `huddle clears the toolbar at ${size.width}x${size.height}`,
        ).toBeGreaterThanOrEqual(fit.toolbar.bottom - 1);
      }
      expect(fit.scrollY, `no page scroll needed at ${size.width}x${size.height}`).toBe(0);
      expect(
        fit.position,
        `huddle is frame-anchored on desktop at ${size.width}x${size.height}`,
      ).toBe('fixed');
      expect(
        fit.top,
        `huddle top on screen at ${size.width}x${size.height}`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        fit.bottom,
        `huddle bottom on screen at ${size.width}x${size.height}`,
      ).toBeLessThanOrEqual(fit.height);
      expect(
        fit.scrollHeight,
        `huddle needs no internal scroll at ${size.width}x${size.height}`,
      ).toBeLessThanOrEqual(fit.clientHeight + 1);
      expect(
        fit.cards.length,
        `play cards are rendered at ${size.width}x${size.height}`,
      ).toBeGreaterThan(0);
      for (const card of fit.cards) {
        expect(
          card.top,
          `play card starts inside the frame at ${size.width}x${size.height}`,
        ).toBeGreaterThanOrEqual(0);
        expect(
          card.bottom,
          `play card ends inside the frame at ${size.width}x${size.height}`,
        ).toBeLessThanOrEqual(fit.height);
      }
      // Calling a play leaves PICK: the cards go away with the snap.
      await page.keyboard.press('KeyJ');
      await expect.poll(() => mode(page)).toBe('PRE_SNAP');
      await expect(page.getByTestId('huddle')).toBeHidden();
    });
  }
});

test.describe('desktop 2P huddle hint', () => {
  test.use({ hasTouch: false });
  for (const size of [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
  ]) {
    test(`2P P1 hint does not cover play cards at ${size.width}x${size.height}`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(size);
      await page.goto('/football/?home=ghouls&away=reapers&quarter=10&players=2');
      await expect(page.getByTestId('controls-close')).toBeVisible();
      await page.getByTestId('controls-close').click();
      await expect.poll(() => mode(page)).toBe('PICK');
      await expect(page.getByTestId('huddle-player')).toBeVisible();
      const fit = await page.evaluate(() => {
        const hint = document.querySelector<HTMLElement>('[data-testid="huddle-player"]')!;
        const h = hint.getBoundingClientRect();
        const overlaps = [
          ...document.querySelectorAll<HTMLElement>(
            '#huddle .gsn-huddle__card, #huddle .gsn-huddle__formations, #huddle .gsn-huddle__drawer',
          ),
        ]
          .filter((el) => el.getBoundingClientRect().height > 0)
          .filter((el) => {
            const b = el.getBoundingClientRect();
            return b.top < h.bottom && b.bottom > h.top && b.left < h.right && b.right > h.left;
          })
          .map((el) => el.className);
        // The hint must be hit-testable as itself, not covered by a card.
        const centre = document.elementFromPoint(h.left + h.width / 2, h.top + h.height / 2);
        return { scrollY, overlaps, hitIsHint: centre === hint || hint.contains(centre) };
      });
      expect(fit.scrollY).toBe(0);
      expect(fit.overlaps, `hint overlaps huddle contents at ${size.width}x${size.height}`).toEqual(
        [],
      );
      expect(fit.hitIsHint, `hint is not covered at ${size.width}x${size.height}`).toBe(true);
    });
  }
});

test('PAT overlay stays tappable at a phone frame', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 560 });
  await page.goto('/football/?home=ghouls&away=reapers&quarter=180');
  await expect.poll(() => mode(page), { timeout: 20_000 }).toBe('PICK');
  await page.getByTestId('controls-close').click();
  await page.keyboard.press('KeyJ'); // pick a play (pad is hidden without a touch context)
  await expect.poll(() => mode(page)).toBe('PRE_SNAP');
  await page.keyboard.press('KeyL'); // hike
  await expect.poll(() => mode(page)).toBe('LIVE');
  // The documented end-zone positioning seam; never mutates score or session.
  await page.evaluate(() =>
    (
      window as unknown as { __mlf: { forceCarrierTo: (x: number, y: number) => void } }
    ).__mlf.forceCarrierTo(112, 26),
  );
  const overlay = page.getByTestId('pat-overlay');
  await expect(overlay).toBeVisible({ timeout: 20_000 });
  // The GO FOR 2 button must be hit-testable, not clipped by a positioned host.
  const hit = await page.getByTestId('pat-two').evaluate((el) => {
    const b = el.getBoundingClientRect();
    const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return {
      inside: at === el || el.contains(at),
      topmost: at?.tagName ?? '',
      top: b.top,
      bottom: b.bottom,
    };
  });
  expect(hit.inside, `GO FOR 2 is hit-testable, not covered (found ${hit.topmost})`).toBe(true);
  expect(hit.top).toBeGreaterThanOrEqual(0);
  expect(hit.bottom).toBeLessThanOrEqual(560);
  await page.getByTestId('pat-two').click();
  await expect(overlay).toBeHidden({ timeout: 5_000 });
  expect(((await page.locator('#banner').textContent()) ?? '').toUpperCase()).toContain(
    '2-PT CONVERSION',
  );
});

test('hockey page labels itself a full match on the rink page', async ({ page }) => {
  await page.goto('/hockey/');
  await expect(page.getByTestId('hockey-match-notice')).toBeVisible();
  await expect(page.getByTestId('hockey-match-notice')).toContainText('FULL MATCH');
});
