import { expect, test, type Page } from '@playwright/test';

/**
 * Hockey rink acceptance for the page at /hockey/: the canvas is one 16:9 box
 * that fits the viewport, the DOM scorebug follows the sim clock, a released
 * pointer stops steering, mute/CRT/hub stay reachable on short screens, and a
 * non-finite seed still boots a playable rink.
 */

interface MlhHandle {
  state(): {
    phase: string;
    clockText: string;
    score: { home: number; away: number };
    puck: { x: number; y: number; carrier: string | null };
    frame: { x: number; y: number; viewWidth: number };
  };
  advance(ticks: number): void;
  demoGoal(): void;
}

const read = {
  canvas: (page: Page) =>
    page.evaluate(() => {
      const c = document.querySelector('#game canvas') as HTMLCanvasElement | null;
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return {
        width: r.width,
        height: r.height,
        top: r.top,
        bottom: r.bottom,
        scrollHeight: document.documentElement.scrollHeight,
      };
    }),
};

const boot = async (page: Page, url = '/hockey/') => {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(
    () => Boolean((window as unknown as { __mlh?: MlhHandle }).__mlh),
    null,
    {
      timeout: 20000,
    },
  );
  await page.waitForTimeout(300);
};

test.describe('hockey rink', () => {
  test('keeps the canvas 16:9 and inside the viewport at desktop, phone portrait and phone landscape', async ({
    browser,
  }) => {
    const viewports = [
      { width: 1366, height: 768, mobile: false },
      { width: 390, height: 844, mobile: true },
      { width: 844, height: 390, mobile: true },
    ];
    for (const vp of viewports) {
      const page = await browser.newPage({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.mobile,
        hasTouch: vp.mobile,
      });
      await boot(page);
      const box = await read.canvas(page);
      expect(box, 'canvas exists').not.toBeNull();
      expect(Math.abs(box!.width / box!.height - 16 / 9)).toBeLessThan(0.02);
      expect(box!.top).toBeGreaterThanOrEqual(0);
      expect(box!.bottom).toBeLessThanOrEqual(vp.height + 1);
      expect(box!.width).toBeGreaterThanOrEqual(160);
      await page.close();
    }
  });

  test('keeps mute, CRT and hub reachable on short screens', async ({ browser }) => {
    const page = await browser.newPage({
      viewport: { width: 844, height: 390 },
      isMobile: true,
      hasTouch: true,
    });
    await boot(page);
    for (const selector of [
      '[data-testid="mute-toggle"]',
      '[data-crt-toggle]',
      '[data-testid="back-hub"]',
    ]) {
      const el = page.locator(selector).first();
      await expect(el, `${selector} exists`).toBeAttached();
      const box = await el.boundingBox();
      expect(box, `${selector} has a box`).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(391);
    }
    await page.close();
  });

  test('drives the DOM scorebug from the same clock as the canvas, updating only on change', async ({
    page,
  }) => {
    await boot(page);
    await page.evaluate(() => (window as unknown as { __mlh: MlhHandle }).__mlh.advance(330));
    await page.waitForTimeout(1200);
    const both = await page.evaluate(() => {
      const h = (window as unknown as { __mlh: MlhHandle }).__mlh;
      return {
        dom: document.querySelector('#scorebug')?.textContent ?? '',
        sim: h.state().clockText,
      };
    });
    expect(both.dom).toContain(both.sim);
    const mutations = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let n = 0;
          const mo = new MutationObserver((list) => (n += list.length));
          mo.observe(document.querySelector('#scorebug')!, { childList: true });
          setTimeout(() => {
            mo.disconnect();
            resolve(n);
          }, 1000);
        }),
    );
    // Clock ticks once per displayed second: a rebuilt-every-tick display would be ~60.
    expect(mutations).toBeLessThanOrEqual(4);
  });

  test('a released pointer never steers; the keyboard rules', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => (window as unknown as { __mlh: MlhHandle }).__mlh.advance(320));
    const box = await page.locator('#game canvas').boundingBox();
    await page.mouse.move(box!.x + box!.width * 0.85, box!.y + box!.height * 0.85);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(100);
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => (window as unknown as { __mlh: MlhHandle }).__mlh.state());
    await page.keyboard.up('ArrowUp');
    // With ArrowUp held the puck (carried or loose) must not be dragged down.
    expect(st.puck.y).toBeLessThan(40);
  });

  test('a non-finite URL seed still boots a playable rink and a seed of 0 is honoured', async ({
    page,
  }) => {
    await boot(page, '/hockey/?seed=Infinity');
    const phase = await page.evaluate(
      () => (window as unknown as { __mlh: MlhHandle }).__mlh.state().phase,
    );
    expect(['FACEOFF', 'PLAY']).toContain(phase);
    await boot(page, '/hockey/?seed=0');
    const zeroPhase = await page.evaluate(
      () => (window as unknown as { __mlh: MlhHandle }).__mlh.state().phase,
    );
    expect(['FACEOFF', 'PLAY']).toContain(zeroPhase);
  });
});
