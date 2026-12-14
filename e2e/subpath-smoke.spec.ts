import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';

// This smoke test covers asset paths, not the pre-match setup screen.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('mla.football.skipSetup', '1');
  });
});

// Run only via playwright.subpath.config.ts (build with --base=/monster-league-arcade/, served
// under that prefix). The default config ignores this file.
const BASE = '/monster-league-arcade/';

function trackRequests(page: Page) {
  const outside: string[] = [];
  const own: string[] = [];
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.hostname !== '127.0.0.1') return; // fonts etc.
    if (!u.pathname.startsWith(BASE)) outside.push(`${u.pathname} (HTTP ${r.status()})`);
    else if (r.status() !== 200) outside.push(`${u.pathname} HTTP ${r.status()}`);
    else own.push(u.pathname);
  });
  return { outside, own };
}

test('hub renders art and links stay under the base path', async ({ page }) => {
  const errors = trackErrors(page);
  const { outside, own } = trackRequests(page);
  await page.goto('');
  await expect(page.getByTestId('gsn-chrome')).toBeVisible();
  await page.getByRole('button', { name: /Rotting Deadskins/ }).click();
  await expect(page.getByTestId('faction-coach-portrait')).toBeVisible();
  await page.waitForTimeout(500);
  expect(outside).toEqual([]);
  expect(own.some((p) => p.startsWith(`${BASE}assets/portraits/`))).toBe(true);
  expect(errors).toEqual([]);

  await page.getByTestId('card-football').click();
  await expect(page).toHaveURL(new RegExp(`${BASE}football/$`));
  await page.getByTestId('back-hub').click();
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
  await page.getByTestId('card-hockey').click();
  await expect(page).toHaveURL(new RegExp(`${BASE}hockey/$`));
});

test('football boots and loads atlas, sprites and arenas from the base path', async ({ page }) => {
  const errors = trackErrors(page);
  const { outside, own } = trackRequests(page);
  await page.goto('football/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('scorebug')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(outside).toEqual([]);
  expect(own).toContain(`${BASE}assets/atlas.json`);
  expect(own.some((p) => p.startsWith(`${BASE}assets/sprites/`))).toBe(true);
  expect(own.some((p) => p.startsWith(`${BASE}assets/arenas/`))).toBe(true);
  expect(errors).toEqual([]);
});

test('fonts render offline under the hub CSP at the subpath', async ({ page }) => {
  const errors = trackErrors(page);
  const external: string[] = [];
  const violations: string[] = [];
  page.on('request', (r) => {
    const url = r.url();
    if (url.startsWith('blob:') || url.startsWith('data:')) return;
    if (new URL(url).hostname !== '127.0.0.1') external.push(url);
  });
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });

  for (const route of ['', 'football/', 'hockey/']) {
    const response = await page.goto(route);
    expect(response?.headers()['content-security-policy']).toContain("font-src 'self'");
    await expect(page.getByTestId('gsn-chrome')).toBeVisible();
    await expect(page.locator('.gsn-brand')).toHaveText('GSN 66.6');
    // Text must actually paint at a measurable size using the offline stack.
    // `getComputedStyle().fontFamily` alone only echoes the declaration, so
    // measure real glyphs and confirm no webfont is pending or remote-loaded.
    const painted = await page.locator('.gsn-brand').evaluate((node) => {
      const style = getComputedStyle(node);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return { width: 0, family: style.fontFamily, fonts: 'unavailable' };
      ctx.font = `${style.fontSize} ${style.fontWeight} ${style.fontFamily}`;
      return {
        width: ctx.measureText(node.textContent ?? '').width,
        family: style.fontFamily,
        fonts: document.fonts.status,
      };
    });
    expect(painted.width).toBeGreaterThan(0);
    expect(painted.family).toMatch(/monospace/);
    expect(painted.fonts).toBe('loaded');
    // No @font-face may be fetched from a third party; the hub CSP would block
    // it and the request/violation assertions below would catch the attempt.
    expect(await page.evaluate(() => Array.from(document.fonts).length)).toBe(0);

    // Built CSS itself must not pull a remote stylesheet (which CSP would
    // block). Same-origin @imports are legal and must remain allowed.
    const cssLinks = await page.locator('link[rel="stylesheet"]').all();
    expect(cssLinks.length).toBeGreaterThan(0);
    for (const link of cssLinks) {
      const href = await link.getAttribute('href');
      const cssResponse = await page.request.get(new URL(href ?? '', page.url()).toString());
      expect(cssResponse.status()).toBe(200);
      const css = await cssResponse.text();
      expect(css).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
      expect(css).not.toMatch(/@import\s+(?:url\()?\s*['"]?https?:\/\//);
      expect(css).not.toMatch(/url\(\s*['"]?https?:\/\//);
    }
  }

  await page.waitForTimeout(500);
  expect(external).toEqual([]);
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('hockey loads and gallery resolves art relative to the base', async ({ page }) => {
  const errors = trackErrors(page);
  const { outside } = trackRequests(page);
  await page.goto('hockey/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await page.goto('gallery.html');
  await page.waitForTimeout(800);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});
