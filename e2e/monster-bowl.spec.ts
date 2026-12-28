import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { trackErrors } from './errors';
import { P1, tap } from './keys';
import { screenshotDir } from './screenshot-path';

/**
 * ML-LEAGUE ticket 6: Monster Bowl driven entirely by REAL keyboard events.
 * `?mode=bowl` opens the bowl setup even with the skip seam set; `?quarter=10`
 * and `?difficulty=easy` are setup-only seams. `__mlf` is read for assertions
 * only — never used to pick, snap or mutate the run.
 */
test.use({ viewport: { width: 1280, height: 720 } });
test.setTimeout(300_000);

interface Snapshot {
  phase: string;
  mode: string;
  down: number;
  possession: string;
}

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const h = (window as unknown as { __mlf?: Record<string, unknown> }).__mlf ?? {};
    return {
      phase: String(h.phase ?? ''),
      mode: String(h.mode ?? ''),
      down: Number(h.down ?? 1),
      possession: String(h.possession ?? ''),
    };
  });

async function playToResult(page: Page): Promise<void> {
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect.poll(async () => (await snapshot(page)).mode, { timeout: 15_000 }).toBe('PICK');
  const deadline = Date.now() + 240_000;
  for (;;) {
    const s = await snapshot(page);
    if (s.phase === 'GAME_OVER') return;
    expect(Date.now(), 'match did not reach GAME_OVER').toBeLessThan(deadline);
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
      await page.waitForTimeout(700);
      await page.keyboard.up(P1.right);
    } else {
      await page.waitForTimeout(150);
    }
  }
}

async function backToBracket(page: Page): Promise<void> {
  const card = page.getByTestId('result-card');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('result-hint')).toContainText('BRACKET');
  // The result card ignores input during its 0.6s accidental-restart lockout.
  await page.waitForTimeout(900);
  await tap(page, P1.A);
  await expect(page.getByTestId('bracket-screen')).toBeVisible({ timeout: 15_000 });
}

test('Monster Bowl: bracket, semifinal, reload resume, champion and MVP', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/football/?mode=bowl&quarter=10&difficulty=easy');

  // Setup: cycle home faction once, then A/Down/A to kick off the bowl.
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  await tap(page, P1.left);
  await tap(page, P1.A);
  await tap(page, P1.A);
  await tap(page, P1.A);

  const bracket = page.getByTestId('bracket-screen');
  await expect(bracket).toBeVisible();
  await expect(page.getByTestId('bracket-semi-1')).toBeVisible();
  await expect(page.getByTestId('bracket-semi-2')).toBeVisible();
  await expect(page.getByTestId('bracket-championship')).toBeVisible();
  await expect(page.getByTestId('bracket-semi-1').locator('[data-you="true"]')).toHaveCount(1);
  // The bracket names the zombie team Fester Valley Stiffs, never the retired name.
  await expect(bracket).toContainText('Fester Valley Stiffs');
  await expect(bracket).not.toContainText(/deadskin/i);
  await expect(page.getByTestId('bracket-primary')).toContainText('PLAY NEXT MATCH');

  await tap(page, P1.A);
  await playToResult(page);
  await backToBracket(page);
  // The finished match took its prompt and its H listener with it: nothing reopens the
  // beaten opponent's card over the bracket.
  await expect(page.getByTestId('onboard-prompt')).toHaveCount(0);
  await page.keyboard.press('KeyH');
  await expect(page.getByTestId('controls-card')).toHaveCount(0);
  // The semifinal score is recorded; both CPU-played semis show numbers.
  await expect(page.getByTestId('bracket-semi-1')).not.toContainText('—');
  await expect(page.getByTestId('bracket-semi-2')).not.toContainText('—');
  await page.screenshot({ path: join(screenshotDir, 'mlleague-bracket.png') });

  // Reload mid-run: the saved run resumes at the bracket.
  await page.reload();
  await expect(bracket).toBeVisible();
  await expect(page.getByTestId('bracket-stage')).toContainText('SAVED RUN');
  await expect(page.getByTestId('bracket-secondary')).toContainText('ABANDON');
  await tap(page, P1.A);
  await expect(page.getByTestId('bracket-primary')).not.toContainText('RESUME');

  const primary = page.getByTestId('bracket-primary');
  if ((await primary.innerText()).includes('SIMULATE REST')) {
    await tap(page, P1.A);
  } else {
    await expect(primary).toContainText('PLAY NEXT MATCH');
    await tap(page, P1.A);
    await playToResult(page);
    await backToBracket(page);
  }
  await expect(page.getByTestId('bracket-champion')).toBeVisible();
  await expect(page.getByTestId('bracket-mvp')).toContainText('MVP:');
  expect(errors).toEqual([]);
});

test('corrupt bowl save is discarded silently and normal setup shows', async ({ page }) => {
  const errors = trackErrors(page);
  await page.addInitScript(() => {
    window.localStorage.setItem('monster-league:bowl:v1', '{not-json');
  });
  await page.goto('/football/');
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  await expect(page.getByTestId('bracket-screen')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a saved Monster Bowl run from before the rename still loads and shows the new name', async ({
  page,
}) => {
  const errors = trackErrors(page);
  // A real mid-run save written before the franchise was renamed: the bracket
  // teams and the MVP tally still carry the retired names.
  const legacy = {
    v: 1,
    seed: 1993,
    humanFaction: 'reapers',
    arena: 'home',
    difficulty: 'normal',
    stage: 'semi',
    results: [],
    mvpTally: {
      'deadskins:Lurch Lombardi': { name: 'Lurch Lombardi', faction: 'deadskins', td: 2, cas: 1 },
      'reapers:Femur Fitzgerald': {
        name: 'Femur Fitzgerald',
        faction: 'reapers',
        td: 1,
        cas: 0,
      },
    },
    bowl: {
      teams: [
        {
          factionId: 'reapers',
          name: 'Boneyard Reapers',
          crestColor: '#F4EFE6',
          seed: 1,
        },
        {
          factionId: 'deadskins',
          name: 'Rotting Deadskins',
          crestColor: '#6B8E23',
          seed: 2,
        },
        {
          factionId: 'nightstalkers',
          name: 'Transylvania Nightstalkers',
          crestColor: '#990024',
          seed: 3,
        },
        {
          factionId: 'ghouls',
          name: 'Salem Bayou Ghouls',
          crestColor: '#7B2CBF',
          seed: 4,
        },
      ],
      semifinals: [
        [
          { factionId: 'reapers', name: 'Boneyard Reapers', crestColor: '#F4EFE6', seed: 1 },
          { factionId: 'ghouls', name: 'Salem Bayou Ghouls', crestColor: '#7B2CBF', seed: 4 },
        ],
        [
          {
            factionId: 'deadskins',
            name: 'Rotting Deadskins',
            crestColor: '#6B8E23',
            seed: 2,
          },
          {
            factionId: 'nightstalkers',
            name: 'Transylvania Nightstalkers',
            crestColor: '#990024',
            seed: 3,
          },
        ],
      ],
      winners: {},
      champion: null,
      runnerUp: null,
      mvp: null,
      ceremonyTriggered: false,
    },
  };
  await page.addInitScript((raw) => {
    window.localStorage.setItem('monster-league:bowl:v1', raw);
  }, JSON.stringify(legacy));
  await page.goto('/football/?mode=bowl');
  const bracket = page.getByTestId('bracket-screen');
  await expect(bracket).toBeVisible();
  await expect(page.getByTestId('bracket-stage')).toContainText('SAVED RUN');
  await expect(bracket).toContainText('Fester Valley Stiffs');
  await expect(bracket).not.toContainText(/deadskin/i);
  expect(errors).toEqual([]);
});
