import type { Page } from '@playwright/test';

/** The slice of the hockey debug handle (window.__mlh) the full-match specs read. */
export interface HockeyHandle {
  state(): {
    seed: number;
    phase: string;
    period: number;
    clock: number;
    score: { home: number; away: number };
    paused: boolean;
    rinkFocused: boolean;
    controlled: { id: string; x: number; y: number; steer: { x: number; y: number } | null };
    /** Every human-driven skater: one in a solo match, two in a two-player match. */
    humans: Array<{ team: 'home' | 'away'; id: string; x: number; y: number }>;
    puck: { x: number; y: number; state: string; carrier: string | null };
  };
  advance(ticks: number): void;
  isPaused(): boolean;
  matchResult(): {
    home: number;
    away: number;
    winner: 'home' | 'away' | null;
    reason: string;
    shootout: { home: number; away: number } | null;
  };
}

type HockeyWindow = Window & { __mlh?: HockeyHandle };

/** Wait until a live match (not a torn-down one) is on the page and in `phase`/`period`. */
export async function waitForMatch(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const s = (window as HockeyWindow).__mlh?.state();
    return Boolean(s && s.period === 1 && s.phase !== 'MATCH_END');
  });
}

export const hockeyState = (page: Page): Promise<ReturnType<HockeyHandle['state']>> =>
  page.evaluate(() => (window as HockeyWindow).__mlh!.state());

/** Skip sim time through the scene's own fixed-tick seam. */
export const advance = (page: Page, ticks: number): Promise<void> =>
  page.evaluate((n) => (window as HockeyWindow).__mlh!.advance(n), ticks);

/** Run the opening face-off out so orders reach live play. */
export async function skipFaceoff(page: Page): Promise<void> {
  await waitForMatch(page);
  await page.evaluate(() => {
    const h = (window as HockeyWindow).__mlh!;
    for (let i = 0; i < 700 && h.state().phase !== 'PLAY'; i++) h.advance(1);
  });
}

/** Play the rest of the match out (the CPU keeps playing) until the final horn. */
export async function playOut(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const h = (window as HockeyWindow).__mlh!;
    for (let i = 0; i < 60 && h.state().phase !== 'MATCH_END'; i++) {
      h.advance(600);
      await new Promise((done) => setTimeout(done, 0));
    }
  });
}

/**
 * Hold a key and return how far up the ice human `i` skated. Control can hop to
 * a team-mate who picks up the puck, so only a stretch by one skater counts.
 */
export async function skateUp(page: Page, key = 'ArrowUp', i: 0 | 1 = 0): Promise<number> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const before = (await hockeyState(page)).humans[i]!;
    await page.keyboard.down(key);
    await page.waitForTimeout(300);
    await page.keyboard.up(key);
    const after = (await hockeyState(page)).humans[i]!;
    if (after.id === before.id && before.y > -30) return before.y - after.y;
    await advance(page, 30);
  }
  return Number.NaN;
}
