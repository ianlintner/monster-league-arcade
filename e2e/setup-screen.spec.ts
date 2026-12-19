import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { P1, tap } from './keys';
import { screenshotDir } from './screenshot-path';

/**
 * ML-LEAGUE ticket 2 acceptance. This spec deliberately does NOT use the shared
 * fixture: no skip key is seeded, so the real setup screen is exercised. Every
 * selection below is a real keyboard event; `window.__mlf` is read only for
 * assertions.
 */

type Mlf = {
  setup: () => {
    home: string;
    away: string;
    arena: string;
    players: number;
    difficulty: string;
  };
  session: {
    roster: { home: { faction: string }; away: { faction: string } };
  } | null;
  spriteSheets: { home: string; away: string };
  hazardManager: () => { arena: string } | null;
};

test.use({ viewport: { width: 1280, height: 720 } });

const chosen = {
  home: 'ghouls',
  away: 'nightstalkers',
  arena: 'ectoplasm-swamp',
  players: 1,
  difficulty: 'normal',
};

async function press(page: Page, key: string, count = 1): Promise<void> {
  for (let i = 0; i < count; i += 1) await tap(page, key);
}

test('keyboard picks factions and arena, persists, and refuses a same-faction pairing', async ({
  page,
}) => {
  await page.goto('/football/');
  const screen = page.getByTestId('setup-screen');
  await expect(screen).toBeVisible();
  await expect(page.getByTestId('option-home-reapers')).toHaveAttribute('aria-pressed', 'true');

  // MLA-POLISH-2: at 1280x720 the whole setup, including Kick Off and the
  // controls legend in the header, must fit without any scrolling.
  const kick = page.getByTestId('setup-kickoff');
  const box = await kick.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(720);
  const fits = await page.evaluate(() => ({
    legend: document.querySelector('.gsn-setup__legend')?.textContent ?? '',
  }));
  expect(fits.legend).toContain('W/S Row');
  expect(fits.legend).toContain('J/Space Confirm');
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLImageElement>('.gsn-setup img')].every((img) => img.complete),
  );
  writeFileSync(join(screenshotDir, 'mlleague-setup-1280x720.png'), await page.screenshot());

  // Home -> Salem Bayou Ghouls (wrap backwards). Their home arena is preselected.
  await press(page, P1.left);
  await expect(page.getByTestId('option-home-ghouls')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('option-arena-ectoplasm-swamp')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Away -> Transylvania Nightstalkers.
  await press(page, P1.down);
  await press(page, P1.right);
  await expect(page.getByTestId('option-away-nightstalkers')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Arena: switch away and back so the arena row itself is exercised.
  await press(page, P1.down);
  await press(page, P1.left);
  await expect(page.getByTestId('option-arena-brimstone-hellfire-pit')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await press(page, P1.right);
  await expect(page.getByTestId('option-arena-ectoplasm-swamp')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Capture the chosen setup at 1280x720 before kickoff.
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLImageElement>('.gsn-setup img')].every((img) => img.complete),
  );
  writeFileSync(join(screenshotDir, 'mlleague-setup.png'), await page.screenshot());

  await press(page, P1.down); // row -> Players (stay 1P)
  await press(page, P1.down); // row -> CPU difficulty (stays Normal)
  await press(page, P1.down); // row -> Kick off
  await press(page, P1.A); // confirm with J
  await expect(screen).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __mlf?: Mlf }).__mlf?.setup()))
    .toEqual(chosen);
  const played = await page.evaluate(() => {
    const mlf = (window as unknown as { __mlf?: Mlf }).__mlf;
    return {
      home: mlf?.session?.roster.home.faction,
      away: mlf?.session?.roster.away.faction,
      arena: mlf?.hazardManager()?.arena,
      sheets: mlf?.spriteSheets,
    };
  });
  expect(played).toEqual({
    home: 'GHOULS',
    away: 'NIGHTSTALKERS',
    arena: 'ectoplasm-swamp',
    sheets: { home: 'salem_bayou_ghouls', away: 'transylvania_nightstalkers' },
  });

  // Reload with a clean URL: the saved choice is preselected on the screen.
  await page.reload();
  await expect(screen).toBeVisible();
  await expect(page.getByTestId('option-home-ghouls')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('option-away-nightstalkers')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('option-arena-ectoplasm-swamp')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Same-faction choice is refused: warning shown and kickoff disabled.
  await press(page, P1.down); // home row -> away row
  await press(page, P1.right); // nightstalkers -> ghouls (same as home)
  await expect(page.getByTestId('option-away-ghouls')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('setup-warning')).toBeVisible();
  await expect(page.getByTestId('setup-kickoff')).toHaveAttribute('aria-disabled', 'true');
  await press(page, P1.down);
  await press(page, P1.down);
  await press(page, P1.down);
  await press(page, P1.A);
  await expect(screen).toBeVisible();
});

test('setup screen pins Kick Off on a 390px phone without horizontal overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/football/');
  const screen = page.getByTestId('setup-screen');
  await expect(screen).toBeVisible();
  const metrics = await page.evaluate(() => {
    const kick = document.querySelector<HTMLElement>('[data-testid="setup-kickoff"]')!;
    const box = kick.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bottom: box.bottom,
      position: getComputedStyle(kick.closest('.gsn-setup__row')!).position,
    };
  });
  expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth);
  expect(metrics.position).toBe('sticky');
  expect(metrics.bottom).toBeLessThanOrEqual(844);
  await expect(page.getByTestId('setup-kickoff')).toBeVisible();
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLImageElement>('.gsn-setup img')].every((img) => img.complete),
  );
  writeFileSync(join(screenshotDir, 'mlleague-setup-390x844.png'), await page.screenshot());
});
