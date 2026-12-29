import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { P1, tap } from './keys';

/**
 * Regression: the play-result banner entrance used to scale a full-width
 * banner to 1.6, widening the document (463x789 layout viewport on a
 * 390x664 phone; document 1492px in a 1366 window).
 *
 * This drives a REAL play result — pick a card, install the frame sampler,
 * snap, and let the play conclude into the BANNER result — then asserts
 * every sampled frame, including frames captured while the
 * `.gsn-banner--enter` (gsn-banner-slam) animation is actually running,
 * keeps documentElement.scrollWidth <= innerWidth at the window width.
 */
type Sample = {
  scrollWidth: number;
  innerWidth: number;
  entranceActive: boolean;
};

interface Sampler {
  samples: Sample[];
  sawEntrance: boolean;
  stop: () => void;
}

async function installSampler(page: Page): Promise<void> {
  await page.evaluate(() => {
    const sampler: Sampler = {
      samples: [],
      sawEntrance: false,
      stop: () => {
        sampler.stop = () => {};
      },
    };
    let stopped = false;
    sampler.stop = () => {
      stopped = true;
    };
    const tick = () => {
      if (stopped) return;
      const el = document.querySelector<HTMLElement>('.gsn-banner--enter');
      const running = el
        ? el
            .getAnimations()
            .filter(
              (a) =>
                a.playState === 'running' &&
                (a as CSSAnimation).animationName === 'gsn-banner-slam',
            ).length
        : 0;
      const entranceActive = running > 0;
      if (entranceActive) sampler.sawEntrance = true;
      sampler.samples.push({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
        entranceActive,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    (window as unknown as { __overflowSampler: Sampler }).__overflowSampler = sampler;
  });
}

async function collectSamples(page: Page): Promise<Sampler> {
  // Give the entrance a chance to finish, then stop sampling and read back.
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const s = (window as unknown as { __overflowSampler: Sampler }).__overflowSampler;
    s.stop();
    return { samples: s.samples, sawEntrance: s.sawEntrance, stop: () => {} };
  });
}

function assertNoOverflow(samples: Sample[], sawEntrance: boolean, width: number) {
  expect(samples.length, 'sampler ran').toBeGreaterThan(5);
  expect(sawEntrance, 'sampler captured at least one frame with gsn-banner-slam running').toBe(
    true,
  );
  expect(
    samples.filter((s) => s.entranceActive).length,
    'at least two entrance frames sampled',
  ).toBeGreaterThanOrEqual(2);
  for (const s of samples) {
    expect(s.innerWidth).toBe(width);
    expect(
      s.scrollWidth,
      `scrollWidth ${s.scrollWidth} > innerWidth ${s.innerWidth}`,
    ).toBeLessThanOrEqual(s.innerWidth);
  }
}

async function seed(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('mla.football.seenControls', '1');
    window.localStorage.setItem('mla.football.skipSetup', '1');
  });
}

async function mobileTap(page: Page, control: string) {
  const button = page.getByTestId(`touch-${control}`);
  await expect(button).toBeVisible();
  await button.tap();
  await page.waitForTimeout(40);
}

test('real play result never widens the document at 390x664 (mobile emulation)', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 664 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  try {
    await seed(page);
    await page.goto('/football/?home=ghouls&away=reapers');
    await expect(page.locator('#game canvas')).toBeVisible();
    await expect(page.getByTestId('huddle-overlay')).toBeVisible();

    await mobileTap(page, 'A'); // pick play card A
    await expect(page.getByTestId('huddle-overlay')).toBeHidden();

    await installSampler(page); // running BEFORE the snap / result banner
    await mobileTap(page, 'C'); // snap
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as { __overflowSampler: Sampler }).__overflowSampler.sawEntrance,
          ),
        { timeout: 20_000 },
      )
      .toBe(true);
    await expect(page.locator('#banner > .gsn-banner--kinetic')).toBeVisible();

    const { samples, sawEntrance } = await collectSamples(page);
    assertNoOverflow(samples, sawEntrance, 390);
  } finally {
    await context.close();
  }
});

test('real play result never widens the document at 1366x768 (desktop)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/football/?home=ghouls&away=reapers');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __mlf: { mode: string } }).__mlf.mode))
    .toBe('PICK');

  await tap(page, P1.A);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __mlf: { mode: string } }).__mlf.mode))
    .toBe('PRE_SNAP');

  await installSampler(page); // running BEFORE the snap / result banner
  await tap(page, P1.C);
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as { __overflowSampler: Sampler }).__overflowSampler.sawEntrance,
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
  await expect(page.locator('#banner > .gsn-banner--kinetic')).toBeVisible();

  const { samples, sawEntrance } = await collectSamples(page);
  assertNoOverflow(samples, sawEntrance, 1366);
});
