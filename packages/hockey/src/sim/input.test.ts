import { describe, expect, it } from 'vitest';
import { createMatch, mergedInput, step } from './sim';
import { runMatch } from './runner';
import { cpuInput } from './cpu';
import type { CpuLevel, InputFrame, MatchState, TeamId } from './types';

const noInput: InputFrame = { move: {} };

function finish(state: MatchState, limit = 60 * 60 * 14): MatchState {
  while (state.phase !== 'MATCH_END' && state.ticks < limit) step(state, noInput);
  expect(state.phase).toBe('MATCH_END');
  return state;
}

/** Play ticks of live hockey, used by the determinism probes. */
function firstPlay(state: MatchState): MatchState {
  while (state.phase !== 'PLAY' && state.phase !== 'MATCH_END') step(state);
  return state;
}

describe('determinism', () => {
  it('replaying a recorded input log consumes the human orders and gives the same state', () => {
    const cfg = { seed: 1234, humans: ['home'] as TeamId[] };
    const log: InputFrame[] = Array.from({ length: 60 * 60 * 14 }, (_, i) => {
      if (i % 211 !== 0) return noInput;
      // Record a command per skater id so both humans and AI stay isolated.
      return {
        move: { 'home-0': { x: 1, y: 0 }, 'home-1': { x: 0, y: 1 }, 'home-2': { x: -1, y: 0 } },
        shoot: i % 422 === 0 ? ['home-0'] : undefined,
        pass: i % 633 === 0 ? ['home-1'] : undefined,
        check: i % 844 === 0 ? ['home-2'] : undefined,
        turbo: ['home-0'],
      } satisfies InputFrame;
    });
    const a = createMatch(cfg);
    const b = createMatch(cfg);
    let applied = 0;
    let humanShots = 0;
    while (a.phase !== 'MATCH_END' && a.ticks < 60 * 60 * 14) {
      const frame = log[a.ticks] ?? noInput;
      const shotsBefore = a.stats.shots.home;
      step(a, frame);
      step(b, frame);
      if (frame.shoot) applied += 1;
      if (a.stats.shots.home > shotsBefore && frame.shoot?.includes('home-0')) humanShots += 1;
    }
    expect(a.phase).toBe('MATCH_END');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(applied).toBeGreaterThan(0);
    // The recorded human shoot order actually reached the shooter, not just the log.
    expect(humanShots).toBeGreaterThan(0);
    // The recorded human frame, not the CPU, drives the human skaters: a human order
    // for a home skater is kept, an order for the away (CPU) team is dropped.
    const probe = createMatch(cfg);
    firstPlay(probe);
    const m = mergedInput(probe, { move: { 'away-0': { x: 1, y: 1 } }, shoot: ['away-0'] });
    expect(m.move['away-0']).not.toEqual({ x: 1, y: 1 });
    expect(m.shoot).not.toContain('away-0');
    const own = mergedInput(probe, { move: { 'home-0': { x: 1, y: 0 } }, shoot: ['home-0'] });
    expect(own.shoot).toContain('home-0');
  });
  it('two humans can both check and turbo on the same tick, and a CPU never replaces them', () => {
    // One human per side: both send a check and a turbo the same tick.
    const state = createMatch({ seed: 77, humans: ['home', 'away'] });
    firstPlay(state);
    // Stage a legal hit for each side: put the target in range of its checker. The
    // two pairs are far apart so one hit can never disturb the other.
    const put = (id: string, x: number, y: number) => {
      const p = state.players.find((s) => s.id === id)!;
      p.x = x;
      p.y = y;
      p.cooldown = 0;
      p.penaltyBox = 0;
    };
    put('home-0', -40, 0);
    put('away-1', -39.5, 0);
    put('away-0', 40, 0);
    put('home-1', 39.5, 0);
    put('home-2', 0, 40);
    for (const p of state.players) if (p.role === 3) put(p.id, p.team === 'home' ? -90 : 90, 0);
    state.puck.state = 'LOOSE';
    state.puck.carrier = null;
    state.puck.x = 0;
    state.puck.y = -40;
    state.puck.vx = 0;
    state.puck.vy = 0;
    const checksBefore = { ...state.stats.checks };
    const turboBefore = new Map(state.players.map((p) => [p.id, p.turbo]));
    const frame = mergedInput(state, {
      move: { 'home-0': { x: 0, y: 0 }, 'away-0': { x: 0, y: 0 } },
      check: ['home-0', 'away-0'],
      turbo: ['home-0', 'away-0'],
    });
    expect(frame.check).toEqual(expect.arrayContaining(['home-0', 'away-0']));
    expect(frame.turbo).toEqual(expect.arrayContaining(['home-0', 'away-0']));
    // A tiny stick magnitude keeps both checkers near their targets but non-zero so
    // turbo still drains.
    frame.move = { 'home-0': { x: 0, y: 0.05 }, 'away-0': { x: 0, y: 0.05 } };
    step(state, frame);
    expect(state.stats.checks.home).toBe(checksBefore.home + 1);
    expect(state.stats.checks.away).toBe(checksBefore.away + 1);
    expect(state.players.find((p) => p.id === 'home-0')!.turbo).toBeLessThan(
      turboBefore.get('home-0')!,
    );
    expect(state.players.find((p) => p.id === 'away-0')!.turbo).toBeLessThan(
      turboBefore.get('away-0')!,
    );
  });
  it('a CPU order never overwrites a human order for the same team, on any tick', () => {
    // Human on home only; run real CPU ticks and watch for collisions with the order.
    const state = createMatch({ seed: 5, humans: ['home'] });
    firstPlay(state);
    let collisions = 0;
    let humanTurbos = 0;
    for (let i = 0; i < 60 * 40 && state.phase !== 'MATCH_END'; i++) {
      const frame: InputFrame = {
        move: { 'home-0': { x: 1, y: 0 } },
        turbo: i % 3 === 0 ? ['home-0'] : undefined,
      };
      const merged = mergedInput(state, frame);
      const cpu = cpuInput(state, 'home', state.cfg.homeCpu, new Set(['home-0']));
      if (cpu.turbo?.includes('home-0')) collisions += 1;
      if (merged.turbo?.includes('home-0')) humanTurbos += 1;
      step(state, frame);
    }
    expect(humanTurbos).toBeGreaterThan(0);
    expect(collisions).toBe(0);
  });
  it('different seeds diverge', () => {
    const a = finish(createMatch({ seed: 1 }));
    const b = finish(createMatch({ seed: 2 }));
    expect(JSON.stringify(a.stats)).not.toBe(JSON.stringify(b.stats));
  });
  it('rejects invalid config and non-finite move vectors', () => {
    expect(() => createMatch({ periodSeconds: Number.NaN })).toThrow();
    expect(() => createMatch({ periods: 0 })).toThrow();
    expect(() => createMatch({ homeCpu: 'impossible' as CpuLevel })).toThrow();
    const state = createMatch({ seed: 5, humans: ['home'] });
    firstPlay(state);
    step(state, { move: { 'home-0': { x: Number.NaN, y: 2 } } });
    for (const p of state.players) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
    expect(Number.isFinite(state.puck.x)).toBe(true);
    expect(() => runMatch({ config: { seed: 1 }, maxTicks: Number.NaN })).toThrow();
    expect(() => runMatch({ config: { seed: 1 }, maxTicks: Number.POSITIVE_INFINITY })).toThrow();
  });
});
