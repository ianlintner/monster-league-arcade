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
      scorebug: box('#scorebug'),
      field: box('#game canvas'),
      // The in-flow control bar is the single prompt on desktop (the pinned
      // onboard strip is hidden there); it carries the down-and-distance line.
      prompt: box('.gsn-control-bar__prompt'),
      banner: box('#banner > .gsn-banner--kinetic'),
      smallText: [...document.querySelectorAll<HTMLElement>('#scorebug *')]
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

const badge = (page: Page) => page.getByTestId('bribe-badge');

/** Two-key pre-snap combo with real presses, spaced past the 60 Hz input poll. */
async function combo(page: Page, ...keys: string[]): Promise<void> {
  for (const key of keys) {
    await tap(page, key);
    await page.waitForTimeout(120);
  }
}

/** Open the match and call a run, stopping before the snap. */
async function toPreSnap(page: Page): Promise<void> {
  await page.goto('/football/?home=ghouls&away=reapers');
  await expect.poll(() => mode(page)).toBe('PICK');
  await tap(page, P1.A);
  await expect.poll(() => mode(page)).toBe('PRE_SNAP');
}

for (const size of [
  { width: 1280, height: 720 },
  { width: 1280, height: 380 },
]) {
  test.describe(`ref status at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('a ref-status row appearing mid-match never pushes the result off screen', async ({
      page,
    }) => {
      await toPreSnap(page);
      const before = await frame(page);
      await combo(page, P1.B, P1.A); // bribe the ref: a new scorebug row, no window resize
      await expect(badge(page)).toContainText('BRIBED REF');
      const bribed = await frame(page);
      expect(bribed.scorebug!.bottom, 'the row takes real height').toBeGreaterThan(
        before.scorebug!.bottom,
      );
      expect(bribed.smallText, 'bribe text is at least 12px').toEqual([]);
      expect(bribed.field!.bottom).toBeLessThanOrEqual(bribed.prompt!.top);

      await tap(page, P1.C);
      await expect.poll(() => mode(page), { timeout: 20_000 }).toBe('BANNER');
      await page.waitForTimeout(300); // let the entrance animation settle
      await expect(badge(page)).toContainText('BRIBED REF');
      const result = await frame(page);
      expect(result.scrollY).toBe(0);
      expect(result.field!.top).toBeGreaterThanOrEqual(result.scorebug!.bottom);
      expect(result.field!.bottom).toBeLessThanOrEqual(result.banner!.top);
      expect(result.banner!.bottom, 'the result clears the prompt').toBeLessThanOrEqual(
        result.prompt!.top,
      );
      expect(result.prompt!.bottom).toBeLessThanOrEqual(result.screen);
      expect(result.smallText).toEqual([]);
    });

    test('the ref-hunt status is readable, and the field grows back when it goes', async ({
      page,
    }) => {
      await toPreSnap(page);
      const before = await frame(page);
      await combo(page, P1.B, P1.B);
      await expect(badge(page)).toContainText('REF HUNT');
      const hunt = await frame(page);
      expect(hunt.smallText, 'hunt text is at least 12px').toEqual([]);
      expect(hunt.field!.bottom).toBeLessThanOrEqual(hunt.prompt!.top);

      await tap(page, P1.C); // the hunt ends with the play
      await expect.poll(() => mode(page), { timeout: 20_000 }).toBe('BANNER');
      await expect(badge(page)).toHaveText('');
      expect((await frame(page)).field).toEqual(before.field);
    });
  });
}

for (const { touch, ...size } of [
  { width: 1280, height: 720, touch: false },
  { width: 1280, height: 380, touch: false },
  { width: 320, height: 480, touch: true },
]) {
  test.describe(`steady field at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size, hasTouch: touch, isMobile: touch });

    test('the field keeps one size from the huddle through the result and back', async ({
      page,
    }) => {
      await page.goto('/football/?home=ghouls&away=reapers');
      await expect.poll(() => mode(page)).toBe('PICK');
      await expect(page.getByTestId('control-bar')).toBeAttached();
      await page.waitForTimeout(200); // the prompt strip has been measured
      await page.evaluate(() => {
        const sizes = new Set<string>();
        (window as unknown as { __fieldSizes: Set<string> }).__fieldSizes = sizes;
        const sample = (): void => {
          const box = document.querySelector('#game canvas')!.getBoundingClientRect();
          sizes.add(`${Math.round(box.width)}x${Math.round(box.height)}@${Math.round(box.top)}`);
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await tap(page, P1.A);
      await expect.poll(() => mode(page)).toBe('PRE_SNAP');
      await tap(page, P1.C);
      await expect.poll(() => mode(page), { timeout: 20_000 }).toBe('BANNER');
      await expect.poll(() => mode(page), { timeout: 20_000 }).toBe('PICK');
      const sizes = await page.evaluate(() => [
        ...(window as unknown as { __fieldSizes: Set<string> }).__fieldSizes,
      ]);
      expect(sizes, 'the field did not pump between plays').toHaveLength(1);
    });
  });
}

for (const size of [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 641, height: 720 },
  { width: 750, height: 360 },
  { width: 750, height: 361 },
  { width: 750, height: 260 },
]) {
  test(`pre-snap Dirty Tricks panel covers no text and controls appear once at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await toPreSnap(page);
    const fit = await page.evaluate(() => {
      const rect = (el: HTMLElement) => {
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
      };
      const visible = (el: HTMLElement) =>
        el.getBoundingClientRect().height > 0 &&
        getComputedStyle(el).visibility !== 'hidden' &&
        !el.closest('.gsn-visually-hidden') &&
        !el.closest('[hidden]');
      const box = (sel: string) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (!el || !visible(el)) return null;
        return {
          ...rect(el),
          text: el.textContent ?? '',
          inner: el.innerText ?? '',
        };
      };
      const overlapArea = (
        a: { top: number; bottom: number; left: number; right: number } | null,
        b: { top: number; bottom: number; left: number; right: number } | null,
      ) =>
        !a || !b
          ? 0
          : Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
            Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const drawerEl = document.querySelector<HTMLElement>('[data-testid="nasty-presnap-drawer"]');
      const drawer = drawerEl && visible(drawerEl) ? rect(drawerEl) : null;

      // Every visible text line: smallest elements carrying non-empty text, real box.
      const textEls = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
        if (drawerEl && el.closest('[data-testid="nasty-presnap-drawer"]')) return false;
        if (!visible(el)) return false;
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
        if (!hasText) return false;
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.height > 0;
      });
      const textLines = textEls.map((el) => ({
        tag: el.tagName.toLowerCase(),
        cls: el.className || '',
        text: (el.innerText ?? el.textContent ?? '').trim(),
        ...rect(el),
      }));
      const covered = drawer
        ? textLines
            .filter((t) => overlapArea(drawer, t) > 0)
            .map((t) => `${t.tag}.${t.cls}: ${t.text}`)
        : [];

      const prompt = box('.gsn-control-bar__prompt');
      const scorebug = box('#scorebug');
      const statusEls = [
        ...document.querySelectorAll<HTMLElement>(
          '[role="status"], [aria-live="polite"], [aria-live="assertive"]',
        ),
      ]
        .filter((el) => visible(el))
        .map((el) => ({ cls: el.className || '', text: (el.textContent ?? '').trim() }));
      return {
        drawer,
        prompt,
        scorebug,
        onboard: box('.gsn-onboard-prompt'),
        covered,
        statusEls,
      };
    });
    expect(fit.drawer, 'dirty-tricks drawer visible in PRE_SNAP').not.toBeNull();
    expect(fit.drawer!.bottom, 'drawer inside frame').toBeLessThanOrEqual(size.height);
    expect(fit.drawer!.top, 'drawer inside frame').toBeGreaterThanOrEqual(0);
    expect(fit.covered, 'drawer covers no visible text line').toEqual([]);
    expect(fit.prompt, 'control-bar prompt visible').not.toBeNull();
    expect(fit.onboard, 'pinned prompt must not duplicate the control bar').toBeNull();
    expect(fit.prompt!.text, 'whole down-and-distance line readable').toContain(
      'DOWN 1 · 10 TO GO',
    );
    expect(
      fit.prompt!.text.split('DOWN 1 · 10 TO GO'),
      'down-and-distance stated once',
    ).toHaveLength(2);
    expect(
      fit.statusEls.filter((s) => s.cls.indexOf('gsn-control-bar__prompt') >= 0),
      'visible control prompt is not itself a live region',
    ).toHaveLength(0);
    const liveStatus = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="control-bar-status"]');
      if (!el) return null;
      return {
        role: el.getAttribute('role'),
        live: el.getAttribute('aria-live'),
        visuallyHidden: el.classList.contains('gsn-visually-hidden'),
        text: el.textContent ?? '',
      };
    });
    expect(liveStatus, 'hidden clock-free status region exists').not.toBeNull();
    expect(liveStatus!.role).toBe('status');
    expect(liveStatus!.live).toBe('polite');
    expect(liveStatus!.visuallyHidden).toBe(true);
    expect(liveStatus!.text, 'announced instruction has no clock').not.toMatch(/\b\d{2}:\d{2}\b/);
    expect(liveStatus!.text, 'announced instruction names the hike').toContain('[C=L] Hike');
    // Every drawer row fully inside the drawer's box (no clipped last row).
    const rowsFit = await page.evaluate(() => {
      const drawer = document.querySelector<HTMLElement>('[data-testid="nasty-presnap-drawer"]')!;
      const db = drawer.getBoundingClientRect();
      const items = [...drawer.querySelectorAll<HTMLElement>('.gsn-huddle__drawer-item')].map(
        (el) => {
          const b = el.getBoundingClientRect();
          return b.top >= db.top - 1 && b.bottom <= db.bottom + 1;
        },
      );
      return { scrollHeight: drawer.scrollHeight, clientHeight: drawer.clientHeight, items };
    });
    expect(rowsFit.scrollHeight, 'drawer content fits its capped box').toBeLessThanOrEqual(
      rowsFit.clientHeight + 1,
    );
    expect(rowsFit.items, 'every drawer row is fully inside the box').toEqual(
      rowsFit.items.map(() => true),
    );
    await page.screenshot({
      path: `test-results/desktop-presnap-${size.width}x${size.height}.png`,
    });
  });
}

test('the live status does not mutate while the instruction is unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await toPreSnap(page);
  const mutations = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const el = document.querySelector<HTMLElement>('[data-testid="control-bar-status"]')!;
        let count = 0;
        const observer = new MutationObserver(() => {
          count += 1;
        });
        observer.observe(el, { characterData: true, childList: true, subtree: true });
        window.setTimeout(() => {
          observer.disconnect();
          resolve(count);
        }, 2000);
      }),
  );
  expect(mutations, 'no re-announcement while instruction is unchanged').toBe(0);
});
