import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { screenshotDir } from './screenshot-path';
import { P1, tap } from './keys';

// Captures the art-uplift deliverable as real, reproducible screenshots under
// docs/screenshots/. The gallery page renders the regenerated assets at 4x
// nearest-neighbour from the served bundle; the football route shows the field.

declare global {
  interface Window {
    __mlf?: {
      phase: string;
      mode: string;
      spriteBackedActors: number;
      openWindows: () => void;
      throwTo: (t: 'A' | 'B' | 'C') => void;
      forceCarrierTo: (x: number, y: number) => void;
    };
    __galleryReady?: Promise<void>;
  }
}

/** Map a 0-based play card index to the real P1 key that calls it (A/B/C). */
function pickKey(index: number): string {
  return ([P1.A, P1.B, P1.C] as const)[index]!;
}

/** Call a play card then snap the ball, driving real keyboard events. */
async function callAndSnap(page: Page, index: number): Promise<void> {
  await tap(page, pickKey(index));
  await page.waitForTimeout(80);
  await tap(page, P1.C);
}

test('captures the asset gallery screenshot', async ({ page }) => {
  await page.goto('/gallery.html');
  await expect(page.locator('h1')).toHaveText(/art uplift gallery/i);
  // The gallery draws both <img> elements and sprite strips onto <canvas> from
  // detached Image() loads that an img.complete check cannot see. Await the
  // explicit readiness signal the page resolves once every tracked load (canvas
  // and <img>, including onerror releases) has settled.
  await page.waitForFunction(
    () => (window as Window & { __galleryReady?: Promise<void> }).__galleryReady,
    undefined,
    { timeout: 10_000 },
  );
  // Belt-and-braces: there must be no still-loading <img> left either.
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('img')];
    return imgs.every((i) => i.complete && i.naturalWidth > 0);
  });
  // The renamed zombie team is labelled with its short name here, never the
  // retired one, in captions or accessible names.
  const captions = await page.evaluate(() =>
    [...document.querySelectorAll('.lbl')].map((n) => n.textContent ?? ''),
  );
  expect(captions).toContain('Stiffs (home)');
  expect(captions).toContain('Stiffs (away)');
  expect(captions).toContain('Stiffs crest');
  expect(captions).toContain('Stiffs coach');
  const galleryText = await page.evaluate(() => document.body.innerText);
  expect(galleryText).toMatch(/Stiffs/);
  expect(galleryText).not.toMatch(/deadskin/i);
  const buf = await page.screenshot({ fullPage: true });
  writeFileSync(join(screenshotDir, 'gallery.png'), buf);
});

/** Open the football route and wait until the game scene has booted. */
async function openField(page: Page): Promise<void> {
  await page.goto('/football/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('scorebug')).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__mlf), undefined, { timeout: 10_000 });
  // Give the first render loop a tick so `spriteBackedActors` is populated.
  await page.waitForTimeout(300);
}

test('football field renders sprite-backed actors, not rectangles', async ({ page }) => {
  await openField(page);
  // Advance from the play-call huddle into the PRE_SNAP formation, where the
  // scene renders all 14 field players plus the referee in idle stance.
  await tap(page, pickKey(0));
  await page.waitForTimeout(300);
  // No actor may regress to a flat rectangle: the scene must report 15
  // sprite-backed actors (14 field players + 1 referee).
  const count = await page.evaluate(() => window.__mlf!.spriteBackedActors);
  expect(count).toBe(15);
});

test('captures the pre-snap formation screenshot', async ({ page }) => {
  await openField(page);
  // Confirm the opening play to reach the pre-snap huddle (idle stances, both
  // teams in home/away colours, ball at the line of scrimmage).
  await tap(page, pickKey(0));
  await page.waitForTimeout(300);
  writeFileSync(join(screenshotDir, 'football-presnap.png'), await page.screenshot());
});

test('captures the mid-run screenshot', async ({ page }) => {
  await openField(page);
  await callAndSnap(page, 0);
  await page.waitForTimeout(700);
  writeFileSync(join(screenshotDir, 'football-midrun.png'), await page.screenshot());
});

test('captures the pass-in-flight screenshot', async ({ page }) => {
  await openField(page);
  await callAndSnap(page, 2); // Quick Slants (pass)
  await page.evaluate(() => window.__mlf!.openWindows());
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__mlf!.throwTo('A'));
  await page.waitForTimeout(150);
  // Distinct filename: `football-pass-hazard.spec.ts` writes `football-pass.png`
  // *after* the banner, so a shared path would let that suite overwrite this
  // genuinely in-flight capture (or vice-versa).
  writeFileSync(join(screenshotDir, 'football-pass-inflight.png'), await page.screenshot());
});

test('captures the tackle screenshot', async ({ page }) => {
  await openField(page);
  await callAndSnap(page, 0); // run play: carrier meets the defence
  // Let the run carry into contact — the knockdown/dive states show here.
  await page.waitForTimeout(1200);
  writeFileSync(join(screenshotDir, 'football-tackle.png'), await page.screenshot());
});

test('captures the touchdown screenshot', async ({ page }) => {
  await openField(page);
  await callAndSnap(page, 0);
  // Relocate the carrier to the far end zone so the run resolves a touchdown.
  await page.evaluate(() => window.__mlf!.forceCarrierTo(112, 26));
  await page.waitForTimeout(1200);
  writeFileSync(join(screenshotDir, 'football-touchdown.png'), await page.screenshot());
});

test.describe('ML-LEAGUE arena captures', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  /** Open an arena via the L2 setup seam, then advance to the idle formation. */
  async function openArenaField(page: Page, arena: string): Promise<void> {
    await page.goto(`/football/?home=ghouls&away=nightstalkers&arena=${arena}`);
    await expect(page.locator('#game canvas')).toBeVisible();
    await page.waitForFunction(() => Boolean(window.__mlf), undefined, { timeout: 10_000 });
    await tap(page, pickKey(0)); // play call → PRE_SNAP idle stances
    await page.waitForTimeout(350);
  }

  test('captures the ectoplasm swamp at 1280x720 with bog and sludge in frame', async ({
    page,
  }) => {
    await openArenaField(page, 'ectoplasm-swamp');
    const kinds = await page.evaluate(() => {
      type H = { hazards: Array<{ kind: string }>; setup: () => { arena: string } };
      const h = (window as unknown as { __mlf: H }).__mlf;
      return { arena: h.setup().arena, kinds: h.hazards.map((x) => x.kind) };
    });
    expect(kinds.arena).toBe('ectoplasm-swamp');
    expect(kinds.kinds).toContain('BOG');
    expect(kinds.kinds).toContain('SLUDGE');
    writeFileSync(join(screenshotDir, 'mlleague-swamp.png'), await page.screenshot());
  });

  test('captures a telegraphed brimstone geyser at 1280x720', async ({ page }) => {
    await openArenaField(page, 'brimstone-hellfire-pit');
    const geysers = await page.evaluate(() => {
      type H = {
        setup: () => { arena: string };
        hazards: Array<{ kind: string; armed: boolean; telegraphSeconds: number }>;
      };
      const h = (window as unknown as { __mlf: H }).__mlf;
      return {
        arena: h.setup().arena,
        telegraphed: h.hazards.filter(
          (x) => x.kind === 'LAVA_GEYSER' && !x.armed && x.telegraphSeconds > 0,
        ).length,
      };
    });
    expect(geysers.arena).toBe('brimstone-hellfire-pit');
    expect(geysers.telegraphed).toBeGreaterThan(0);
    writeFileSync(join(screenshotDir, 'mlleague-hellfire.png'), await page.screenshot());
  });
});
