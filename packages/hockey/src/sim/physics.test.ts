import { describe, expect, it } from 'vitest';
import { createMatch, step } from './sim';
import { CHECK_RADIUS, CONTACT_DISTANCE } from './internal';
import { separate } from './rink';
import { RINK } from './types';
import type { MatchState } from './types';

/** Play ticks of live hockey, used by the stall detector probes. */
function firstPlay(state: MatchState): MatchState {
  while (state.phase !== 'PLAY' && state.phase !== 'MATCH_END') step(state);
  return state;
}

describe('check contact, net crossing and post cooldown', () => {
  it('a check lands at full contact distance pushed apart by separation', () => {
    // Separation stops overlapping skaters at exactly 2 * playerRadius; reach must have
    // a real margin above that or floating-point rounding decides the hit.
    expect(CHECK_RADIUS).toBeGreaterThan(CONTACT_DISTANCE + 0.25);
    for (let i = 0; i < 200; i++) {
      const state = createMatch({ seed: 40 + i, humans: ['home'] });
      firstPlay(state);
      const a = state.players.find((p) => p.id === 'home-0')!;
      const b = state.players.find((p) => p.id === 'away-0')!;
      a.x = 0;
      a.y = 0;
      a.cooldown = 0;
      b.x = 0.5;
      b.y = 0.3;
      b.cooldown = 0;
      b.penaltyBox = 0;
      state.puck.state = 'LOOSE';
      state.puck.carrier = null;
      state.puck.x = 0;
      state.puck.y = 40;
      state.puck.vx = 0;
      state.puck.vy = 0;
      for (const p of state.players) {
        if (p.id === 'home-0' || p.id === 'away-0') continue;
        p.x = p.team === 'home' ? -80 : 80;
        p.y = p.role === 3 ? 0 : 30;
      }
      const before = state.stats.checks.home;
      step(state, { move: { 'home-0': { x: 0.01, y: 0 } }, check: ['home-0'] });
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      expect(d).toBeGreaterThanOrEqual(CONTACT_DISTANCE - 0.01);
      expect(state.stats.checks.home, `seed ${40 + i} dist ${d.toFixed(3)}`).toBe(before + 1);
    }
  });
  it('separation never pushes two skaters closer than check reach', () => {
    const p = { x: 0, y: 0, vx: 0, vy: 0 } as never;
    const q = { x: 0.4, y: 0.2, vx: 0, vy: 0 } as never;
    separate(p, q);
    const d = Math.hypot(
      (q as { x: number }).x - (p as { x: number }).x,
      (q as { y: number }).y - (p as { y: number }).y,
    );
    expect(d).toBeCloseTo(CONTACT_DISTANCE, 6);
    expect(d).toBeLessThan(CHECK_RADIUS);
  });
  it('a puck that was already behind the line cannot score by skating sideways', () => {
    const state = createMatch({ seed: 51, humans: ['home'] });
    firstPlay(state);
    const carrier = state.players.find((p) => p.id === 'home-0')!;
    state.players = state.players.filter((p) => p.id === carrier.id);
    carrier.x = 97;
    carrier.y = 12;
    carrier.vx = 0;
    carrier.vy = -0.5;
    state.puck.state = 'CARRIED';
    state.puck.carrier = carrier.id;
    state.puck.x = carrier.x + 2.6;
    state.puck.y = carrier.y;
    for (let i = 0; i < 120; i++) step(state, { move: { 'home-0': { x: 0, y: -1 } } });
    expect(state.stats.goals.home).toBe(0);
    expect(state.stats.goals.away).toBe(0);
    expect(state.phase).toBe('PLAY');
  });
  it('a carried puck still scores when the carry point crosses the mouth from the front', () => {
    const state = createMatch({ seed: 52, humans: ['home'] });
    firstPlay(state);
    const carrier = state.players.find((p) => p.id === 'home-0')!;
    state.players = state.players.filter((p) => p.id === carrier.id);
    carrier.x = 86;
    carrier.y = 0;
    carrier.vx = 0;
    carrier.vy = 0;
    state.puck.state = 'CARRIED';
    state.puck.carrier = carrier.id;
    state.puck.x = carrier.x + 2.6;
    state.puck.y = 0;
    for (let i = 0; i < 120 && state.phase === 'PLAY'; i++)
      step(state, { move: { 'home-0': { x: 1, y: 0 } } });
    expect(state.stats.goals.home).toBe(1);
    // Carried in or shot, a goal is one shot on goal.
    expect(state.stats.shots.home).toBe(1);
  });
  it('a goal from a shot counts that shot once', () => {
    const state = createMatch({ seed: 52, humans: ['home'] });
    firstPlay(state);
    const shooter = state.players.find((p) => p.id === 'home-0')!;
    state.players = [shooter];
    Object.assign(shooter, { x: 80, y: 0, vx: 0, vy: 0 });
    Object.assign(state.puck, { state: 'CARRIED', carrier: shooter.id, x: 82.6, y: 0 });
    step(state, { move: {}, shoot: [shooter.id] });
    for (let i = 0; i < 60 && state.phase === 'PLAY'; i++) step(state);
    expect(state.stats.goals.home).toBe(1);
    expect(state.stats.shots.home).toBe(1);
  });
  it('a loose puck already past the line does not score, but one crossing from the front does', () => {
    const state = createMatch({ seed: 53, humans: ['home'] });
    firstPlay(state);
    state.players = state.players.filter((p) => p.role === 3);
    state.puck.state = 'LOOSE';
    state.puck.carrier = null;
    state.puck.x = 92;
    state.puck.y = 0;
    state.puck.vx = 0;
    state.puck.vy = 0;
    step(state);
    expect(state.stats.goals.home).toBe(0);
    state.puck.x = 87;
    state.puck.y = 0;
    state.puck.vx = 60;
    state.puck.vy = 0;
    for (let i = 0; i < 30 && state.phase === 'PLAY'; i++) step(state);
    expect(state.stats.goals.home).toBe(1);
  });
  it('the post cooldown expires on its own so a second post contact fires', () => {
    const state = createMatch({ seed: 54, humans: ['home'] });
    firstPlay(state);
    state.players = state.players.filter((p) => p.role === 3);
    const line = RINK.length / 2 - RINK.goalLine / 2;
    const postY = RINK.netHalfWidth + 1;
    const postCount = () => state.events.filter((e) => e.kind === 'post').length;
    const fire = () => {
      const before = postCount();
      state.puck.state = 'LOOSE';
      state.puck.carrier = null;
      state.puck.x = line - 2;
      state.puck.y = postY;
      state.puck.vx = 30;
      state.puck.vy = 0;
      state.puck.shotActive = false;
      for (let i = 0; i < 30 && postCount() === before; i++) step(state);
    };
    fire();
    expect(postCount()).toBe(1);
    expect(state.puck.postCooldown).toBeGreaterThan(0);
    // Wait out the cooldown with the puck parked mid-ice.
    state.puck.x = 0;
    state.puck.y = 0;
    state.puck.vx = 0;
    state.puck.vy = 0;
    for (let i = 0; i < 60; i++) step(state);
    expect(state.puck.postCooldown).toBe(0);
    fire();
    expect(postCount()).toBe(2);
  });
});
