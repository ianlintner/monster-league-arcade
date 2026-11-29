import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { trackErrors } from './errors';
import { P1, tap } from './keys';

/**
 * Arena/faction plumbing acceptance (ML-LEAGUE scope 1). The L2 query seam
 * selects the match setup; every gameplay action below is a REAL keyboard event
 * and `window.__mlf` is only read for assertions. No `pick()/snap()/throwTo()`
 * driver calls and no direct session mutation.
 */

interface SetupView {
  home: string;
  away: string;
  arena: string;
  players: number;
  difficulty: string;
}

interface Probe {
  phase: string;
  mode: string;
  down: number;
  possession: string;
  setup: SetupView;
  homeFaction: string;
  awayFaction: string;
  arena: string;
  hazardKinds: string[];
  sheets: { home: string; away: string };
}

const probe = (page: Page): Promise<Probe> =>
  page.evaluate(() => {
    type Handle = {
      phase: string;
      mode: string;
      down: number;
      possession: string;
      setup: () => SetupView;
      spriteSheets: { home: string; away: string };
      hazards: Array<{ kind: string }>;
      hazardManager: () => { arena: string };
      session: {
        roster: { home: { faction: string }; away: { faction: string } };
      };
    };
    const h = (window as unknown as { __mlf?: Handle }).__mlf;
    return {
      phase: h?.phase ?? '',
      mode: h?.mode ?? '',
      down: h?.down ?? 1,
      possession: h?.possession ?? '',
      setup: h?.setup() ?? ({} as SetupView),
      homeFaction: h?.session?.roster?.home?.faction ?? '',
      awayFaction: h?.session?.roster?.away?.faction ?? '',
      arena: h?.hazardManager()?.arena ?? '',
      hazardKinds: (h?.hazards ?? []).map((x) => x.kind),
      sheets: h?.spriteSheets ?? { home: '', away: '' },
    };
  });

async function openArena(page: Page, query: string): Promise<void> {
  await page.goto(`/football/?${query}`);
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect.poll(async () => (await probe(page)).mode, { timeout: 10_000 }).toBe('PICK');
}

test('ectoplasm swamp: chosen factions, arena, hazards and sprites drive the match', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openArena(page, 'home=ghouls&away=nightstalkers&arena=ectoplasm-swamp');
  const s = await probe(page);

  expect(s.setup).toEqual({
    home: 'ghouls',
    away: 'nightstalkers',
    arena: 'ectoplasm-swamp',
    players: 1,
    difficulty: 'normal',
  });
  expect(s.homeFaction).toBe('GHOULS');
  expect(s.awayFaction).toBe('NIGHTSTALKERS');
  expect(s.arena).toBe('ectoplasm-swamp');
  expect(s.hazardKinds).toContain('BOG');
  expect(s.hazardKinds).toContain('SLUDGE');
  expect(s.sheets.home).toBe('salem_bayou_ghouls');

  // Real keys: call a run, hike, steer the carrier, and let the down whistle.
  await tap(page, P1.A);
  await expect.poll(async () => (await probe(page)).mode, { timeout: 5_000 }).toBe('PRE_SNAP');
  await tap(page, P1.C);
  await expect.poll(async () => (await probe(page)).mode, { timeout: 5_000 }).toBe('LIVE');
  await page.keyboard.down(P1.right);
  await page.waitForTimeout(900);
  await page.keyboard.up(P1.right);
  await expect.poll(async () => (await probe(page)).mode, { timeout: 15_000 }).not.toBe('LIVE');
  const afterWhistle = await probe(page);
  expect(['BANNER', 'PICK', 'PRE_SNAP']).toContain(afterWhistle.mode);

  expect(errors).toEqual([]);
});

test('brimstone hellfire pit: chosen arena spawns telegraphed lava geysers', async ({ page }) => {
  const errors = trackErrors(page);
  await openArena(
    page,
    'home=ghouls&away=nightstalkers&arena=brimstone-hellfire-pit&players=2&difficulty=nasty',
  );
  const s = await probe(page);
  expect(s.setup).toEqual({
    home: 'ghouls',
    away: 'nightstalkers',
    arena: 'brimstone-hellfire-pit',
    players: 2,
    difficulty: 'nasty',
  });
  expect(s.arena).toBe('brimstone-hellfire-pit');
  expect(s.homeFaction).toBe('GHOULS');
  expect(s.awayFaction).toBe('NIGHTSTALKERS');
  expect(s.hazardKinds).toContain('LAVA_GEYSER');
  expect(errors).toEqual([]);
});

test('no setup params keep the shipped defaults', async ({ page }) => {
  await openArena(page, '');
  const s = await probe(page);
  expect(s.setup).toEqual({
    home: 'reapers',
    away: 'deadskins',
    arena: 'cursed-graveyard',
    players: 1,
    difficulty: 'normal',
  });
  expect(s.homeFaction).toBe('REAPERS');
  expect(s.awayFaction).toBe('DEADSKINS');
  expect(s.arena).toBe('cursed-graveyard');
});

/** Play a whole four-quarter match with real keys; never touch driver hooks. */
async function playToFinal(page: Page, deadlineMs: number): Promise<string> {
  const deadline = Date.now() + deadlineMs;
  for (;;) {
    const s = await probe(page);
    if (s.phase === 'GAME_OVER') break;
    expect(Date.now(), 'match did not reach GAME_OVER in time').toBeLessThan(deadline);
    if (s.possession === 'away') {
      await page.waitForTimeout(200);
    } else if (s.mode === 'PICK') {
      await tap(page, s.down >= 4 ? P1.C : P1.A);
      await page.waitForTimeout(80);
    } else if (s.mode === 'PRE_SNAP') {
      await tap(page, P1.C);
      await page.waitForTimeout(80);
    } else if (s.mode === 'LIVE') {
      await page.keyboard.down(P1.right);
      await page.waitForTimeout(600);
      await page.keyboard.up(P1.right);
    } else {
      await page.waitForTimeout(150);
    }
  }
  return (await page.getByTestId('result-reason').textContent()) ?? '';
}

for (const arena of ['ectoplasm-swamp', 'brimstone-hellfire-pit'] as const) {
  test(`seeded 4-quarter CPU match on ${arena} finishes without a hazard forfeit`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const errors = trackErrors(page);
    await openArena(page, `home=ghouls&away=nightstalkers&arena=${arena}&quarter=10`);
    const reason = await playToFinal(page, 240_000);
    expect(reason).toMatch(/FINAL/);
    expect(reason).not.toMatch(/FORFEIT/);
    expect((await probe(page)).setup.arena).toBe(arena);
    expect(errors).toEqual([]);
  });
}
