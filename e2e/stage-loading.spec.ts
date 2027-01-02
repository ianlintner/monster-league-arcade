/**
 * The new look needs code and pictures that the ordinary one does not. Whatever of it does not
 * arrive, the player gets a match: the ordinary one, with a line that says why.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { P1, tap } from './keys';

const SPORTS = [
  {
    sport: 'football',
    address: '/football/?home=reapers&away=deadskins',
    /** The match runs, and is played with the usual keys. */
    plays: async (page: Page): Promise<void> => {
      const mode = () =>
        page.evaluate(() => (window as unknown as { __mlf?: { mode: string } }).__mlf?.mode);
      await expect.poll(mode, { timeout: 15_000 }).toBe('PICK');
      await tap(page, P1.A);
      await expect.poll(mode).toBe('PRE_SNAP');
    },
  },
  {
    sport: 'hockey',
    address: '/hockey/?home=reapers&away=ghouls',
    plays: async (page: Page): Promise<void> => {
      const clock = () =>
        page.evaluate(() => {
          const view = window as unknown as {
            __mlh?: { advance(ticks: number): void; state(): { clock: number } };
          };
          view.__mlh?.advance(60);
          return view.__mlh?.state().clock ?? 60;
        });
      await expect.poll(clock, { timeout: 15_000 }).toBeLessThan(60);
      await tap(page, P1.START);
      await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'pause');
    },
  },
] as const;

/** Hold a file back until the answer is called. */
async function holdBack(page: Page, path: string): Promise<() => void> {
  let send = (): void => {};
  const wait = new Promise<void>((done) => (send = done));
  await page.route(path, async (route) => {
    await wait;
    await route.continue();
  });
  return send;
}

/** The paths of everything a page asks this site for until it is ready. */
async function askedFor(page: Page, address: string, ready: string): Promise<Set<string>> {
  const paths = new Set<string>();
  const note = (request: { url(): string }): void => {
    paths.add(new URL(request.url()).pathname);
  };
  page.on('request', note);
  await page.goto(address);
  await expect(page.locator(ready)).toBeVisible();
  await page.waitForLoadState('networkidle');
  page.off('request', note);
  return paths;
}

for (const { sport, address, plays } of SPORTS) {
  test(`${sport}: any missing file of the new look leads to the ordinary match`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const crashes: string[] = [];
    page.on('pageerror', (error) => crashes.push(error.message));
    const ordinary = await askedFor(page, address, '#game canvas');
    const stage = '[data-testid="stage"]';
    const all = await askedFor(page, `${address}&look=new`, stage);
    const own = [...all].filter((path) => !ordinary.has(path));
    for (const kind of [/\.js$/, /\.css$/, /\.png$/, /\.json$/]) {
      expect(
        own.some((path) => kind.test(path)),
        `${kind} in ${own.join(' ')}`,
      ).toBe(true);
    }

    for (const missing of own) {
      const lost = (url: URL): boolean => url.pathname === missing;
      await page.route(lost, (route) => route.fulfill({ status: 503, body: '' }));
      await page.goto(`${address}&look=new`);
      await expect(page.getByTestId('look-notice'), missing).toBeVisible();
      await expect(page.locator('#game canvas'), missing).toBeVisible();
      await expect(page.locator(stage), missing).toHaveCount(0);
      await expect(page.getByTestId('gsn-chrome'), missing).toBeVisible();
      await page.unroute(lost);
    }
    // The last of them, played.
    await plays(page);
    expect(crashes).toEqual([]);
  });

  test(`${sport}: a cut connection leads to the ordinary match too`, async ({ page }) => {
    await page.route('**/assets/stage/props.png', (route) => route.abort());
    await page.goto(`${address}&look=new`);
    await expect(page.getByTestId('look-notice')).toBeVisible();
    await expect(page.locator('#game canvas')).toBeVisible();
    await expect(page.getByTestId('stage')).toHaveCount(0);
  });

  test(`${sport}: says that it is loading while the pictures are on their way`, async ({
    page,
  }) => {
    const send = await holdBack(page, '**/assets/stage/props.png');
    await page.goto(`${address}&look=new`);
    await expect(page.getByText('LOADING', { exact: true })).toBeVisible();
    send();
    await expect(page.getByTestId('stage')).toBeVisible();
    await expect(page.getByText('LOADING', { exact: true })).toHaveCount(0);
  });

  test(`${sport}: a file that hangs leads to the ordinary match, also when it comes after all`, async ({
    page,
  }) => {
    const late = '**/assets/stage/props.png';
    const send = await holdBack(page, late);
    await page.clock.install();
    await page.goto(`${address}&look=new`);
    await expect(page.getByText('LOADING', { exact: true })).toBeVisible();
    await page.clock.fastForward(31_000);
    await expect(page.getByTestId('look-notice')).toBeVisible();
    await expect(page.locator('#game canvas')).toBeVisible();

    const arrived = page.waitForResponse(late);
    send();
    await (await arrived).finished();
    // Time enough to start the match that nobody wants any more, which would take the keys away.
    await page.waitForTimeout(700);
    await plays(page);
    await expect(page.getByTestId('stage')).toHaveCount(0);
  });
}

test('football: a visit that cannot begin at its title begins at the ordinary setup screen', async ({
  page,
}) => {
  // The other tests in here go straight into a match. A visitor does not.
  await page.addInitScript(() => localStorage.removeItem('mla.football.skipSetup'));
  await page.route('**/assets/ui16/title-*.png', (route) => route.abort());
  await page.goto('/football/?look=new');
  await expect(page.getByTestId('look-notice')).toBeVisible();
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  await expect(page.getByTestId('stage')).toHaveCount(0);
  await page.getByTestId('setup-kickoff').click();
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect(page.getByTestId('stage')).toHaveCount(0);
});
