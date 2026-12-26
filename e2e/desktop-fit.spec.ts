import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { P1, tap } from './keys';

/**
 * A laptop player must see the whole field and what each play did without scrolling.
 * Real keys only; `window.__mlf` is read, never called.
 */
const mode = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { __mlf: { mode: string } }).__mlf.mode);

/** Top and bottom edges of the field, the pinned prompt and (when shown) the banner. */
const frame = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el || el.getBoundingClientRect().height === 0) return null;
      const b = el.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), width: Math.round(b.width) };
    };
    return {
      scrollY,
      screen: innerHeight,
      field: box('#game canvas'),
      prompt: box('[data-testid="onboard-prompt"]'),
      banner: box('#banner > .gsn-banner--kinetic'),
      smallText: [...document.querySelectorAll<HTMLElement>('.gsn-scorebug *')]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()))
        .filter(
          (el) => el.getBoundingClientRect().height > 1 && !el.closest('.gsn-visually-hidden'),
        )
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
        .map((el) => `${el.className}: ${el.innerText}`),
    };
  });

for (const size of [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test(`the whole field and the play result fit at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto('/football/?home=ghouls&away=reapers');
    await expect(page.locator('#game canvas')).toBeVisible();
    await expect.poll(() => mode(page)).toBe('PICK');
    await tap(page, P1.A);
    await expect.poll(() => mode(page)).toBe('PRE_SNAP');

    const live = await frame(page);
    expect(live.scrollY).toBe(0);
    expect(live.field!.bottom, 'the prompt does not cover the field').toBeLessThanOrEqual(
      live.prompt!.top,
    );
    // Fitting must not shrink the game to a postage stamp.
    expect(live.field!.width).toBeGreaterThan(size.width * 0.55);
    expect(live.smallText).toEqual([]);

    await tap(page, P1.C);
    await expect.poll(() => mode(page), { timeout: 20_000 }).toBe('BANNER');
    await page.waitForTimeout(300); // let the entrance animation settle
    const result = await frame(page);
    expect(result.banner, 'the play result is showing').not.toBeNull();
    expect(result.banner!.bottom, 'the play result is above the prompt').toBeLessThanOrEqual(
      result.prompt!.top,
    );
    expect(result.field!.bottom).toBeLessThanOrEqual(result.banner!.top);
    await page.screenshot({ path: `test-results/desktop-result-${size.width}x${size.height}.png` });
  });
}
