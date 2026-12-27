import { describe, expect, it } from 'vitest';
import { FRICTION, HANDLING_SPEED, PICKUP_DISTANCE, PUCK_SPEED, RELEASE_SECONDS } from './internal';
import { createMatch, step } from './sim';
import { humanOrders } from './testPlayer';
import { TICK } from './types';
import type { InputFrame, MatchConfig, MatchState } from './types';

/** The hardest shot there is: a turbo one. */
const FASTEST = PUCK_SPEED * 1.18;

/**
 * Every tick of a match in which the puck went further than it could have travelled. A loose
 * puck goes as far as its own speed takes it; one that was on a stick can at most have been
 * shot. The only two exceptions: the referee puts it on the dot, or a goalie stops it.
 */
function jumps(config: Partial<MatchConfig>, orders?: (m: MatchState) => InputFrame) {
  const match = createMatch(config);
  const found: string[] = [];
  const seen = { board_rebound: 0, save: 0, faceoff: 0, goal: 0, pass: 0, shot: 0 };
  while (match.phase !== 'MATCH_END') {
    const { x, y, vx, vy, carrier } = match.puck;
    const from = match.events.length;
    step(match, orders?.(match) ?? { move: {} });
    const happened = match.events.slice(from).map((e) => e.kind);
    for (const kind of happened) if (kind in seen) seen[kind as keyof typeof seen] += 1;
    if (happened.includes('faceoff') || happened.includes('save')) continue;
    const went = Math.hypot(match.puck.x - x, match.puck.y - y);
    const could = (carrier ? FASTEST : Math.hypot(vx, vy)) * TICK;
    if (went > could + 1e-6)
      found.push(`${match.time.toFixed(2)} s: ${went.toFixed(1)} ft, not ${could.toFixed(1)}`);
  }
  return { found, seen };
}

describe('the puck', () => {
  it('never moves further in a tick than its speed allows', () => {
    const total = { board_rebound: 0, save: 0, faceoff: 0, goal: 0, pass: 0, shot: 0 };
    const cases: Array<[string, Partial<MatchConfig>, ((m: MatchState) => InputFrame)?]> = [];
    for (let seed = 1; seed <= 40; seed++) {
      cases.push([`computer, seed ${seed}`, { seed }]);
      cases.push([`two players, seed ${seed}`, { seed, humans: ['home', 'away'] }, humanOrders]);
    }
    for (const [name, config, orders] of cases) {
      const { found, seen } = jumps(config, orders);
      expect(found, name).toEqual([]);
      for (const kind of Object.keys(total) as Array<keyof typeof total>) total[kind] += seen[kind];
    }
    // Everything that ever moved it by hand really happened in there, many times over.
    for (const [kind, count] of Object.entries(total)) expect(count, kind).toBeGreaterThan(100);
  }, 60_000);

  it('comes off the boards from where it hit them, slower and the other way', () => {
    const match = createMatch({ seed: 5 });
    while (match.phase !== 'PLAY') step(match);
    match.players = match.players.filter((p) => p.role === 3);
    Object.assign(match.puck, { state: 'LOOSE', carrier: null, x: 10, y: 43, vx: 12, vy: 40 });
    step(match);
    expect(match.puck.x).toBeCloseTo(10 + 12 * TICK, 5);
    expect(match.puck.y).toBeCloseTo(43.5, 5);
    expect(match.puck.vx).toBeCloseTo(12 * FRICTION, 5);
    expect(match.puck.vy).toBeCloseTo(-40 * FRICTION * 0.72, 5);
    expect(match.events.at(-1)?.kind).toBe('board_rebound');
  });

  it('slides onto the stick of whoever takes it', () => {
    const match = createMatch({ seed: 6, humans: ['home', 'away'] });
    while (match.phase !== 'PLAY') step(match);
    match.players = match.players.filter((p) => p.id === 'home-0' || p.role === 3);
    const taker = match.players.find((p) => p.id === 'home-0')!;
    Object.assign(taker, { x: 0, y: 0, vx: 0, vy: 0 });
    Object.assign(match.puck, { state: 'LOOSE', carrier: null, x: -3, y: 0, vx: 0, vy: 0 });
    step(match);
    expect(match.puck.carrier).toBe('home-0');
    expect(match.puck.x).toBe(-3);
    step(match);
    expect(match.puck.x).toBeCloseTo(-3 + HANDLING_SPEED * TICK, 3);
    for (let i = 0; i < 10; i++) step(match);
    expect(match.puck.x).toBeCloseTo(taker.x + 2.6, 3);
  });

  it('leaves for good when it is passed back through the passer', () => {
    const match = createMatch({ seed: 7, humans: ['home', 'away'] });
    while (match.phase !== 'PLAY') step(match);
    match.players = match.players.filter((p) => p.team === 'home' && p.role !== 1);
    const passer = match.players.find((p) => p.id === 'home-0')!;
    const mate = match.players.find((p) => p.id === 'home-2')!;
    Object.assign(passer, { x: 20, y: 0, vx: 0, vy: 0 });
    Object.assign(mate, { x: -20, y: 0, vx: 0, vy: 0 });
    Object.assign(match.puck, { state: 'CARRIED', carrier: 'home-0', x: 22.6, y: 0 });
    step(match, { move: {}, pass: ['home-0'] });
    const holders = new Set<string | null>();
    for (let i = 0; i < 90 && match.puck.carrier !== 'home-2'; i++) {
      step(match);
      holders.add(match.puck.carrier);
    }
    expect([...holders]).toEqual([null, 'home-2']);
    // Long enough to get out of the passer's own reach on both sides.
    expect(RELEASE_SECONDS * 48).toBeGreaterThan(PICKUP_DISTANCE + 2.6);
  });
});
