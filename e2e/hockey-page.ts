import type { Page } from '@playwright/test';

interface Point {
  x: number;
  y: number;
}
export type Team = 'home' | 'away';

/** The slice of the hockey debug handle (window.__mlh) the full-match specs read. */
export interface HockeyHandle {
  state(): {
    seed: number;
    phase: string;
    period: number;
    clock: number;
    score: Record<Team, number>;
    paused: boolean;
    rinkFocused: boolean;
    /** `screen` is in canvas pixels, 960 across. */
    controlled: Point & { id: string; screen: Point };
    /** Every human-driven skater: one in a solo match, two in a two-player match. */
    humans: Array<Point & { team: Team; id: string }>;
    puck: Point & { state: string; carrier: string | null };
  };
  skaters(): Array<Point & { id: string; team: Team; role: number; penaltyBox: number }>;
  /** Everything that happened in the match, or everything since entry `from`. */
  events(from?: number): Array<{ kind: string; at: number; team?: Team; player?: string }>;
  advance(ticks: number): void;
  isPaused(): boolean;
  matchResult(): {
    home: number;
    away: number;
    winner: Team | null;
    reason: string;
    shootout: { home: number; away: number } | null;
  };
}

export type HockeyWindow = Window & { __mlh?: HockeyHandle };

/** Wait until a live match (not a torn-down one) is on the page and in `phase`/`period`. */
export async function waitForMatch(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const s = (window as HockeyWindow).__mlh?.state();
    return Boolean(s && s.period === 1 && s.phase !== 'MATCH_END');
  });
}

export const hockeyState = (page: Page): Promise<ReturnType<HockeyHandle['state']>> =>
  page.evaluate(() => (window as HockeyWindow).__mlh!.state());

/** Run the clock faster through the scene's own fixed-tick seam. */
export const advance = (page: Page, ticks: number): Promise<void> =>
  page.evaluate((n) => (window as HockeyWindow).__mlh!.advance(n), ticks);

/**
 * Stop the page's own frames, so that from here on only `advance` moves the match. For tests that
 * measure how far somebody skates: on a slow machine the match would run on between two steps.
 */
export const holdTheClock = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });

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
 * How far human `i`'s skater gets in `ticks`, whatever is held right now. Control can hop to a
 * team-mate who picks up the puck, so only a stretch by one skater counts.
 */
export async function drift(page: Page, ticks = 12, i: 0 | 1 = 0): Promise<Point> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const [before, after] = await page.evaluate(
      ([n, who]) => {
        const h = (window as HockeyWindow).__mlh!;
        const start = h.state().humans[who!]!;
        h.advance(n!);
        return [start, h.state().humans[who!]!] as const;
      },
      [ticks, i],
    );
    if (after.id === before.id) return { x: after.x - before.x, y: after.y - before.y };
  }
  throw new Error('control never stayed with one skater');
}

/** Hold a key and return how far up the ice human `i` skated. */
export async function skateUp(page: Page, key = 'ArrowUp', i: 0 | 1 = 0): Promise<number> {
  await page.keyboard.down(key);
  await page.waitForTimeout(100);
  const { y } = await drift(page, 12, i);
  await page.keyboard.up(key);
  return -y;
}
