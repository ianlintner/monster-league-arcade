import { describe, expect, it } from 'vitest';
import { LivePlay, type LiveActorSpec, type LivePlayInput } from './LivePlay';

/** Minimal 14-actor field: home offense, away defenders, carrier home-RB1. */
function makeInput(overrides: Partial<LivePlayInput> = {}): LivePlayInput {
  const actors: LiveActorSpec[] = [];
  for (const [i, slot] of ['QB', 'RB1', 'RB2/WR', 'WR/TE', 'OL1', 'OL2', 'OL3'].entries()) {
    actors.push({
      id: `home-${slot}`,
      team: 'home',
      side: 'OFFENSE',
      slot,
      x: 0,
      y: i - 3,
      topSpeed: 7,
      acceleration: 1,
      turnRate: 1,
    });
  }
  for (const [i, slot] of ['DL1', 'DL2', 'DL3', 'LB1', 'LB2', 'DB1', 'DB2'].entries()) {
    actors.push({
      id: `away-${slot}`,
      team: 'away',
      side: 'DEFENSE',
      slot,
      x: 90,
      y: i - 3,
      topSpeed: 6.5,
      acceleration: 1,
      turnRate: 1,
    });
  }
  return {
    actors,
    carrierId: 'home-RB1',
    carrierRoute: [{ x: 20, y: 0 }],
    seed: 42,
    los: 25,
    ...overrides,
  };
}

describe('CPU pursuit difficulty', () => {
  it('defaults to today’s speed with no multiplier', () => {
    const play = new LivePlay(makeInput());
    expect(play.topSpeedFor('away-DL1')).toBeCloseTo(6.5);
    expect(play.topSpeedFor('home-QB')).toBeCloseTo(7);
  });

  it('scales only CPU-team AI defenders', () => {
    const play = new LivePlay(makeInput({ cpuPursuitMult: 1.2 }));
    expect(play.topSpeedFor('away-DL1')).toBeCloseTo(6.5 * 1.2);
    expect(play.topSpeedFor('away-DB2')).toBeCloseTo(6.5 * 1.2);
    // The carrier, blockers and the human's own players are untouched.
    expect(play.topSpeedFor('home-RB1')).toBeCloseTo(7);
    expect(play.topSpeedFor('home-OL1')).toBeCloseTo(7);
  });

  it('an easy multiplier slows CPU defenders without touching the offense', () => {
    const play = new LivePlay(makeInput({ cpuPursuitMult: 0.88 }));
    expect(play.topSpeedFor('away-LB1')).toBeCloseTo(6.5 * 0.88);
    expect(play.topSpeedFor('home-WR/TE')).toBeCloseTo(7);
  });
});
