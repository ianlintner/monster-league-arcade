import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const EVIDENCE = join(process.cwd(), 'docs', 'screenshots', 'hockey-full-match');
type Mlh = {
  advance(ticks: number): void;
  state(): {
    phase: string;
    period: number;
    clock: string;
    score: { home: number; away: number };
    paused: boolean;
  };
  matchResult(): {
    home: number;
    away: number;
    winner: 'home' | 'away' | null;
    reason: string;
    shootout: { home: number; away: number } | null;
  };
  isPaused(): boolean;
};

async function finishMatch(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((window as unknown as { __mlh?: Mlh }).__mlh));
  await page.locator('#game').click({ position: { x: 40, y: 40 } });
  // Real keyboard orders during live play: switch, shoot, pass, check.
  for (const key of ['KeyQ', 'Space', 'KeyE', 'ShiftLeft', 'Space', 'KeyQ']) {
    const phase = await page.evaluate(
      () => (window as unknown as { __mlh: Mlh }).__mlh.state().phase,
    );
    if (phase === 'MATCH_END') break;
    await page.keyboard.press(key);
    await page.waitForTimeout(80);
  }
  // Fast-forward the remaining clock with the scene's deterministic tick seam;
  // the passed inputs above are the same ones the sim consumes in real time.
  await page.evaluate(async () => {
    const mlh = (window as unknown as { __mlh: Mlh }).__mlh;
    for (let i = 0; i < 40 && mlh.state().phase !== 'MATCH_END'; i++) {
      mlh.advance(600);
      await new Promise((done) => setTimeout(done, 0));
    }
  });
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'results', {
    timeout: 15000,
  });
}

test('front door to results by keyboard on desktop', async ({ page }) => {
  await mkdir(EVIDENCE, { recursive: true });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await expect(page.getByTestId('card-hockey')).toHaveText('Play Hockey');
  await page.getByTestId('card-hockey').click();
  await expect(page).toHaveURL(/\/hockey\/$/);
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'setup');
  await page.screenshot({ path: join(EVIDENCE, 'desktop-setup.png'), fullPage: true });
  await page
    .getByTestId('hockey-row-home')
    .getByRole('button', { name: 'Boneyard Reapers' })
    .click();
  await page.getByTestId('hockey-howto-open').click();
  await expect(page.getByTestId('hockey-howto')).toContainText('SHOOT');
  await page.getByTestId('hockey-howto-back').click();
  await page.getByTestId('hockey-faceoff').click();
  await expect(page.getByTestId('hockey-overlay')).toBeHidden();
  await expect(page.getByTestId('scorebug')).toContainText('P1');
  await expect(page.getByTestId('scorebug')).not.toContainText('Q1');
  await page.screenshot({ path: join(EVIDENCE, 'desktop-before.png'), fullPage: true });

  await page.getByTestId('hockey-pause').click();
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'pause');
  const frozen = await page.evaluate(
    () => (window as unknown as { __mlh: Mlh }).__mlh.state().clock,
  );
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.state().clock)).toBe(
    frozen,
  );
  await page.getByTestId('hockey-resume').click();

  await finishMatch(page);
  const result = await page.evaluate(() =>
    (window as unknown as { __mlh: Mlh }).__mlh.matchResult(),
  );
  await expect(page.getByTestId('hockey-result')).toContainText('WINS');
  expect(result.winner).not.toBeNull();
  await page.screenshot({ path: join(EVIDENCE, 'desktop-results.png'), fullPage: true });
  await page.getByTestId('hockey-play-again').click();
  await expect(page.getByTestId('hockey-overlay')).toBeHidden();
  expect(
    await page.evaluate(() => (window as unknown as { __mlh: Mlh }).__mlh.state().period),
  ).toBe(1);
  await page.getByTestId('hockey-pause').click();
  await page.getByTestId('hockey-pause-hub').click();
  await expect(page).toHaveURL(/\/$/);
});

test('front door to results by touch on a phone', async ({ browser }) => {
  await mkdir(EVIDENCE, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('card-hockey').tap();
  await expect(page.getByTestId('hockey-overlay')).toHaveAttribute('data-screen', 'setup');
  await page.screenshot({ path: join(EVIDENCE, 'phone-setup.png'), fullPage: true });
  await page.getByTestId('hockey-row-cpu').getByRole('button', { name: 'Easy' }).tap();
  await page.getByTestId('hockey-howto-open').tap();
  await expect(page.getByTestId('hockey-howto')).toBeVisible();
  await page.getByTestId('hockey-howto-back').tap();
  await page.getByTestId('hockey-faceoff').tap();
  await expect(page.getByTestId('hockey-overlay')).toBeHidden();
  await page.screenshot({ path: join(EVIDENCE, 'phone-before.png'), fullPage: true });

  // Every order the keyboard gives has a touch pad; tap them during play.
  for (const order of ['switch', 'shoot', 'pass', 'check'] as const) {
    const pad = page.locator(`[data-hockey-order="${order}"]`);
    if (await pad.isVisible()) {
      await pad.tap();
      await page.waitForTimeout(80);
    }
  }
  await finishMatch(page);
  await expect(page.getByTestId('hockey-result')).toBeVisible();
  const result = await page.evaluate(() =>
    (window as unknown as { __mlh: Mlh }).__mlh.matchResult(),
  );
  expect(result.winner).not.toBeNull();
  await page.screenshot({ path: join(EVIDENCE, 'phone-results.png'), fullPage: true });
  await page.getByTestId('hockey-results-hub').tap();
  await expect(page).toHaveURL(/\/$/);
  await context.close();
});
