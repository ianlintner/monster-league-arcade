import { describe, expect, it } from 'vitest';
import { LONGEST_RUSH_SECONDS, canSkipBreak, clockWait, isOpeningRush, skipBreak } from './pace';
import { createMatch, step } from './sim';
import { humanOrders } from './testPlayer';
import {
  BREAK_GUARD_SECONDS,
  MATCH_MAX_SECONDS,
  MATCH_MIN_SECONDS,
  PERIOD_BREAK_SECONDS,
  TICK,
} from './types';
import type { InputFrame, MatchConfig, MatchState } from './types';

interface Style {
  config?: Partial<MatchConfig>;
  orders?: (m: MatchState) => InputFrame;
  /** Press SHOOT all through every break. */
  skip?: boolean;
}

function play(seed: number, { config, orders, skip }: Style): MatchState {
  const match = createMatch({ ...config, seed });
  while (match.phase !== 'MATCH_END') {
    if (skip) skipBreak(match);
    step(match, orders?.(match) ?? { move: {} });
  }
  return match;
}

/** Whoever has the puck gets a free run at an empty net: as many goals as fit in a match. */
function tradingGoals(match: MatchState): InputFrame {
  const frame: Required<InputFrame> = { move: {}, shoot: [], pass: [], check: [], turbo: [] };
  const owner = match.puck.carrier;
  for (const p of match.players) {
    if (p.penaltyBox > 0) continue;
    const net = { x: p.team === 'home' ? 95 : -95, y: 0 };
    const to = p.id === owner ? net : owner ? { x: p.x, y: p.y >= 0 ? 99 : -99 } : match.puck;
    const far = Math.hypot(to.x - p.x, to.y - p.y) || 1;
    frame.move[p.id] = { x: (to.x - p.x) / far, y: (to.y - p.y) / far };
    frame.turbo.push(p.id);
    if (p.id === owner && Math.abs(net.x - p.x) < 50) frame.shoot.push(p.id);
  }
  return frame;
}

const both = { humans: ['home', 'away'] as MatchConfig['humans'] };
const seconds = (matches: MatchState[]) => {
  const all = matches.map((m) => m.time);
  return { shortest: Math.min(...all), longest: Math.max(...all) };
};

describe('a full match takes four to six minutes', () => {
  const styles: Array<[string, number, Style]> = [
    ['computer against computer', 200, {}],
    ['two players with turbo who shoot in range', 200, { config: both, orders: humanOrders }],
    ['every break skipped', 200, { skip: true }],
    [
      'two players with turbo, every break skipped',
      60,
      { config: both, orders: humanOrders, skip: true },
    ],
    [
      'nothing happens and every break is skipped',
      20,
      { config: { homeCpu: 'easy', awayCpu: 'easy' }, skip: true },
    ],
    ['two friends trade goals from start to finish', 20, { config: both, orders: tradingGoals }],
  ];
  it.each(styles)(
    '%s (%i seeds)',
    (_name, seeds, style) => {
      const matches = Array.from({ length: seeds }, (_, i) => play(i + 1, style));
      const { shortest, longest } = seconds(matches);
      expect(shortest).toBeGreaterThanOrEqual(MATCH_MIN_SECONDS);
      expect(longest).toBeLessThanOrEqual(MATCH_MAX_SECONDS);
      // Whatever the stoppages do, every period has its sixty seconds on the clock.
      for (const m of matches) expect(m.stats.periodPlayTicks).toEqual([3600, 3600, 3600]);
    },
    120_000,
  );

  it('really is tested at both ends: a dull match and a goal feast', () => {
    const dull = play(1, { config: { homeCpu: 'easy', awayCpu: 'easy' }, skip: true });
    const feast = play(1, { config: both, orders: tradingGoals });
    expect(dull.stats.goals.home + dull.stats.goals.away).toBeLessThan(2);
    expect(feast.stats.goals.home + feast.stats.goals.away).toBeGreaterThan(40);
    expect(dull.time).toBeLessThan(MATCH_MIN_SECONDS + 5);
    expect(feast.time).toBeGreaterThan(MATCH_MAX_SECONDS - 10);
  });

  it('a shootout adds no time: it is decided on the tick the final horn ends', () => {
    let shootouts = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const match = play(seed, { config: { homeCpu: 'easy', awayCpu: 'easy' } });
      if (!match.shootout) continue;
      shootouts += 1;
      const horn = match.events.filter((e) => e.kind === 'period_end').at(-1)!;
      for (const e of match.events.filter((e) => e.kind === 'shootout' || e.kind === 'match_end'))
        expect(e.at).toBe(horn.at);
      expect(match.time).toBe(horn.at);
    }
    expect(shootouts).toBeGreaterThan(0);
  }, 30_000);
});

describe('stoppages', () => {
  /** How long each goal celebration of a match lasted, in order. */
  function celebrations(match: MatchState, orders?: Style['orders']): number[] {
    const lengths: number[] = [];
    while (match.phase !== 'MATCH_END') {
      const before = match.phase;
      step(match, orders?.(match) ?? { move: {} });
      if (match.phase === 'GOAL') {
        if (before !== 'GOAL') lengths.push(0);
        lengths[lengths.length - 1]! += TICK;
      }
    }
    return lengths;
  }

  it('take their full time in an ordinary match', () => {
    const lengths = celebrations(createMatch({ seed: 2 }));
    expect(lengths.length).toBeGreaterThan(0);
    for (const length of lengths.slice(0, 3)) expect(length).toBeCloseTo(4.5, 1);
  });

  it('get short once goals have used up the time, but never vanish', () => {
    const lengths = celebrations(createMatch({ seed: 1, ...both }), tradingGoals);
    expect(lengths[0]).toBeCloseTo(4.5, 1);
    expect(lengths.at(-1)).toBeLessThan(1);
    expect(Math.min(...lengths)).toBeGreaterThan(0.4);
  });
});

describe('breaks and opening rushes', () => {
  function toBreak(match: MatchState): MatchState {
    while (match.phase !== 'PERIOD_END') step(match);
    return match;
  }

  it('a break can be skipped after two seconds, not before', () => {
    const match = toBreak(createMatch({ seed: 3 }));
    const horn = match.time;
    skipBreak(match);
    expect(match.phaseDelay).toBe(PERIOD_BREAK_SECONDS);
    while (!canSkipBreak(match)) step(match);
    expect(match.time - horn).toBeCloseTo(BREAK_GUARD_SECONDS, 1);
    skipBreak(match);
    step(match);
    expect(match.phase).toBe('FACEOFF');
    expect(match.period).toBe(2);
  });

  it('the time a skipped break saves is played: puck live, goals count, clock waiting', () => {
    const match = toBreak(createMatch({ seed: 3, homeCpu: 'easy', awayCpu: 'easy' }));
    while (match.phase === 'PERIOD_END') {
      skipBreak(match);
      step(match);
    }
    expect(isOpeningRush(match)).toBe(true);
    while (match.phase === 'FACEOFF') step(match);
    const live = match.time;
    const puck = { x: match.puck.x, y: match.puck.y };
    while (match.phase === 'PLAY' && clockWait(match) > 0) {
      expect(match.clock).toBe(60);
      step(match);
    }
    expect(match.time - live).toBeGreaterThan(10);
    expect(match.time - live).toBeLessThanOrEqual(LONGEST_RUSH_SECONDS + TICK);
    expect(Math.hypot(match.puck.x - puck.x, match.puck.y - puck.y)).toBeGreaterThan(5);
    step(match);
    expect(isOpeningRush(match)).toBe(false);
    expect(match.clock).toBeLessThan(60);
  });

  it('the first period starts its clock with the first face-off', () => {
    const match = createMatch({ seed: 3 });
    expect(isOpeningRush(match)).toBe(false);
    while (match.phase === 'FACEOFF') step(match);
    step(match);
    expect(match.clock).toBeLessThan(60);
  });

  it('a shortened test match has neither budget nor rush', () => {
    const match = createMatch({ seed: 3, periodSeconds: 1 });
    toBreak(match);
    while (match.period === 1) {
      skipBreak(match);
      step(match);
    }
    expect(clockWait(match)).toBe(0);
  });
});
