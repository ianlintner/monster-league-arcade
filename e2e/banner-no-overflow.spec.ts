import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Regression: the play-result banner entrance used to scale a full-width
 * banner to 1.6, widening the document (463x789 layout viewport on a
 * 390x664 phone; document 1492px in a 1366 window). Drive the real
 * `.gsn-banner--enter` animation on a full-width kinetic banner and sample
 * documentElement.scrollWidth every frame through the entrance; it must
 * never exceed innerWidth at either reported size.
 */
async function sampleEntrance(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ samples: { scrollWidth: number; innerWidth: number }[] }>((resolve) => {
        const host = document.getElementById('banner') ?? document.body;
        const el = document.createElement('div');
        el.className = 'gsn-banner gsn-banner--kinetic gsn-banner--enter';
        el.style.width = '100%';
        const head = document.createElement('span');
        head.className = 'gsn-banner__head';
        head.textContent = 'TOUCHDOWN';
        el.append(head);
        host.prepend(el);
        const samples: { scrollWidth: number; innerWidth: number }[] = [];
        const start = performance.now();
        const tick = () => {
          samples.push({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth,
          });
          if (performance.now() - start < 500) requestAnimationFrame(tick);
          else {
            el.remove();
            resolve({ samples });
          }
        };
        requestAnimationFrame(tick);
      }),
  );
}

for (const size of [
  { width: 390, height: 664 },
  { width: 1366, height: 768 },
]) {
  test(`banner entrance never widens the document at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto('/football/?home=ghouls&away=reapers');
    await expect(page.locator('#game canvas')).toBeVisible();
    const { samples } = await sampleEntrance(page);
    expect(samples.length).toBeGreaterThan(5);
    for (const s of samples) {
      expect(s.innerWidth).toBe(size.width);
      expect(
        s.scrollWidth,
        `scrollWidth ${s.scrollWidth} > innerWidth ${s.innerWidth}`,
      ).toBeLessThanOrEqual(s.innerWidth);
    }
  });
}
