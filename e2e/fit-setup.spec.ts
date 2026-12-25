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

/** Rect intersection area in CSS pixels; zero means no overlap. */
async function overlap(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(
    ([selectorA, selectorB]) => {
      const box = (selector: string | undefined): DOMRect | null =>
        selector ? (document.querySelector(selector)?.getBoundingClientRect() ?? null) : null;
      const A = box(selectorA);
      const B = box(selectorB);
      if (!A || !B) return 0;
      const w = Math.min(A.right, B.right) - Math.max(A.left, B.left);
      const h = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      return Math.max(0, w) * Math.max(0, h);
    },
    [a, b],
  );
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
  expect(
    await overlap(page, '[data-testid="setup-screen"]', '[data-testid="touch-controls"]'),
    `setup/pad overlap at ${frame.name}`,
  ).toBe(0);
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
  expect(
    await overlap(page, '[data-testid="controls-card"]', '[data-testid="touch-controls"]'),
    `How to Play/pad overlap at ${frame.name}`,
  ).toBe(0);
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

  await page.getByTestId('touch-A').tap();
  await expect.poll(() => mode(page)).toBe('PRE_SNAP');
  await page.getByTestId('touch-C').tap();
  await expect.poll(() => mode(page)).toBe('LIVE');
  expect(await overlap(page, '[data-testid="touch-controls"]', '#huddle')).toBe(0);
  await page.screenshot({ path: join(screenshotDir, `mlfit-${frame.name}-after-live.png`) });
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

test('hockey page labels itself a preview on the rink page', async ({ page }) => {
  await page.goto('/hockey/');
  await expect(page.getByTestId('hockey-preview-notice')).toBeVisible();
  await expect(page.getByTestId('hockey-preview-notice')).toContainText('PREVIEW');
});
