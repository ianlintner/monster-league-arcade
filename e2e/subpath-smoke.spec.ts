import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './errors';
import { onKeys, toTheCards } from './stage-hands';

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
  await page.getByRole('button', { name: /Fester Valley Stiffs/ }).click();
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

for (const [sport, players, cast] of [
  ['football', 14, 'characters'],
  ['hockey', 8, 'sprites'],
] as const) {
  test(`the new look of ${sport} finds its code and pictures under the base path`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('mla.hockey.skipSetup', '1');
      localStorage.removeItem('mla.football.skipSetup');
    });
    const errors = trackErrors(page);
    const { outside, own } = trackRequests(page);
    await page.goto(`${sport}/?look=new`);
    await expect(page.getByTestId('stage')).toBeVisible();
    // football starts at its title and goes on over the teams to the match
    if (sport === 'football') await toTheCards(page, onKeys(page));
    const seen = await page.evaluate(() => {
      const { players, picture } = (
        window as unknown as {
          __stage: { players: unknown[]; picture: { pixels: Uint32Array } };
        }
      ).__stage;
      return { players: players.length, colours: new Set(picture.pixels).size };
    });
    expect(seen.players).toBe(players);
    // The picture is a match and not a blank screen.
    expect(seen.colours).toBeGreaterThan(40);
    expect(outside).toEqual([]);
    expect(own).toContain(`${BASE}assets/stage/props.png`);
    expect(own).toContain(`${BASE}assets/stage/props.json`);
    for (const folder of [cast, 'ui16']) {
      expect(own.some((path) => path.startsWith(`${BASE}assets/${folder}/`))).toBe(true);
    }
    // It did not fall back to the ordinary look.
    await expect(page.getByTestId('look-notice')).toHaveCount(0);
    await expect(page.locator('#game canvas')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('fonts render offline under the hub CSP at the subpath', async ({ page, baseURL }) => {
  if (!baseURL) throw new Error('Subpath smoke requires a baseURL');
  const origin = new URL(baseURL).origin;
  const errors = trackErrors(page);
  const external: string[] = [];
  const violations: string[] = [];
  page.on('request', (r) => {
    const url = r.url();
    if (url.startsWith('blob:') || url.startsWith('data:')) return;
    if (new URL(url).origin !== origin) external.push(url);
  });
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });

  for (const route of ['', 'football/', 'hockey/']) {
    const response = await page.goto(route);
    expect(response?.headers()['content-security-policy']).toContain("font-src 'self'");
    await expect(page.getByTestId('gsn-chrome')).toBeVisible();
    await expect(page.locator('.gsn-brand')).toHaveText('GSN 66.6');
    const brand = page.locator('.gsn-brand');
    await expect(brand).toBeVisible();
    // Wait for any permitted local faces, then check real DOM layout. The
    // request and CSP assertions catch remote loads, including blocked ones.
    const layout = await brand.evaluate(async (node) => {
      await document.fonts.ready;
      const range = document.createRange();
      range.selectNodeContents(node);
      return {
        width: range.getBoundingClientRect().width,
        family: getComputedStyle(node).fontFamily,
        status: document.fonts.status,
        failed: Array.from(document.fonts).filter((face) => face.status === 'error').length,
      };
    });
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.family).toMatch(/monospace/);
    expect(layout.status).toBe('loaded');
    expect(layout.failed).toBe(0);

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
  await page.addInitScript(() => localStorage.setItem('mla.hockey.skipSetup', '1'));
  const errors = trackErrors(page);
  const { outside } = trackRequests(page);
  await page.goto('hockey/');
  await expect(page.locator('#game canvas')).toBeVisible();
  await page.goto('gallery.html');
  await page.waitForTimeout(800);
  // The gallery labels the renamed zombie team with its short name, never the
  // retired one, in captions or accessible names.
  const captions = await page.locator('.lbl').allInnerTexts();
  expect(captions).toContain('Stiffs (home)');
  expect(captions).toContain('Stiffs (away)');
  expect(captions).toContain('Stiffs crest');
  expect(captions).toContain('Stiffs coach');
  expect(await page.locator('body').innerText()).not.toMatch(/deadskin/i);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('leaving a hockey match lands on the arcade under the base path', async ({ page }) => {
  const { outside } = trackRequests(page);
  await page.goto('hockey/');
  // From the setup screen...
  await page.getByTestId('hockey-setup-hub').click();
  await expect(page.getByTestId('card-hockey')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
  // ...and from the pause menu.
  await page.getByTestId('card-hockey').click();
  await page.getByTestId('hockey-faceoff').click();
  await page.waitForFunction(() => Boolean((window as unknown as { __mlh?: unknown }).__mlh));
  await page.getByTestId('hockey-pause').click();
  await page.getByTestId('hockey-pause-hub').click();
  await expect(page.getByTestId('card-hockey')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
  expect(outside).toEqual([]);
});
