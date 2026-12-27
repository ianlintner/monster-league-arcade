import { describe, expect, it } from 'vitest';
import type { LiveActorState } from '../field/LivePlay';
import { Player, facingOf, huddleSpots, spotOf } from './players';

const actor = (patch: Partial<LiveActorState> = {}): LiveActorState => ({
  id: 'home-RB1',
  team: 'home',
  side: 'OFFENSE',
  slot: 'RB1',
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  stamina: 1,
  diving: false,
  diveTimer: 0,
  downed: false,
  engaged: false,
  hitStop: 0,
  ...patch,
});

describe('direction of play', () => {
  it('puts downfield up the screen and the right of the offence on the right', () => {
    const ball = spotOf(actor(), 25);
    const ahead = spotOf(actor({ x: 5 }), 25);
    const right = spotOf(actor({ y: 5 }), 25);
    expect(ahead.w - ball.w).toBe(5);
    expect(ahead.u).toBe(ball.u);
    expect(right.u - ball.u).toBe(5);
    expect(right.w).toBe(ball.w);
  });

  it('is the same when the computer has the ball: its players look and run up the screen', () => {
    for (const team of ['home', 'away'] as const) {
      const runner = new Player(spotOf(actor({ team, id: `${team}-RB1` }), 40));
      expect(runner.facing, team).toBe(0);
      for (let i = 1; i <= 30; i++) {
        runner.track(spotOf(actor({ team, id: `${team}-RB1`, x: i * 0.13 }), 40), 1 / 60, {});
      }
      expect(runner.facing, team).toBe(0);
      expect(runner.move, team).toBe('run');
      const defender = spotOf(actor({ team, side: 'DEFENSE' }), 40);
      expect(defender.facing, team).toBe(4);
    }
  });
});

describe('facingOf', () => {
  it('counts eighths of a turn clockwise from up the screen', () => {
    expect(facingOf(0, 1, 4)).toBe(0);
    expect(facingOf(1, 1, 4)).toBe(1);
    expect(facingOf(1, 0, 4)).toBe(2);
    expect(facingOf(0, -1, 0)).toBe(4);
    expect(facingOf(-1, 0, 0)).toBe(6);
    expect(facingOf(-1, 1, 4)).toBe(7);
  });

  it('keeps its way near the border between two drawings', () => {
    // 22.5 degrees is the border between up and up-right.
    const at = (degrees: number) => {
      const t = (degrees * Math.PI) / 180;
      return [Math.sin(t), Math.cos(t)] as const;
    };
    expect(facingOf(...at(26), 0)).toBe(0);
    expect(facingOf(...at(26), 1)).toBe(1);
    expect(facingOf(...at(19), 1)).toBe(1);
    expect(facingOf(...at(35), 0)).toBe(1);
    expect(facingOf(...at(-26), 0)).toBe(0);
    expect(facingOf(...at(-35), 0)).toBe(7);
  });
});

describe('Player', () => {
  it('jogs from the huddle to its place and stops there facing the right way', () => {
    const from = huddleSpots('home', 30).find((s) => s.id === 'home-RB1')!;
    const to = { ...from, u: 4, w: 37, facing: 0 as const };
    const player = new Player(from);
    let ran = false;
    for (let i = 0; i < 120; i++) {
      player.jog(to, 1 / 60);
      ran ||= player.move === 'run';
    }
    expect(ran).toBe(true);
    expect(Math.hypot(player.u - 4, player.w - 37)).toBeLessThan(0.05);
    expect(player.move).toBe('stand');
    expect(player.facing).toBe(0);
  });

  it('is exactly where the engine has it soon after a quick snap, without a jump', () => {
    const player = new Player({ ...spotOf(actor(), 20), u: 3, w: 25 });
    let last = player.w;
    for (let i = 1; i <= 40; i++) {
      player.track(spotOf(actor({ x: i * 0.1 }), 20), 1 / 60, {});
      expect(Math.abs(player.w - last)).toBeLessThan(1.4);
      last = player.w;
    }
    expect(player.w).toBeCloseTo(34, 2);
    expect(player.u).toBeCloseTo(0, 2);
  });

  it('takes one run cycle per stride, so feet do not slide', () => {
    const player = new Player(spotOf(actor(), 20));
    for (let i = 1; i <= 100; i++) player.track(spotOf(actor({ x: i * 0.13 }), 20), 1 / 60, {});
    expect(player.strides).toBeCloseTo(13 / 2.6, 1);
  });

  it('shows how a play ended for it before anything else', () => {
    const player = new Player(spotOf(actor(), 20));
    const state = actor({ diving: true });
    player.track(spotOf(state, 20), 1 / 60, { state });
    expect(player.move).toBe('dive');
    player.track(spotOf(state, 20), 1 / 60, { state, told: { downed: true } });
    expect(player.move).toBe('fall');
    player.track(spotOf(state, 20), 1 / 60, { state, told: { downed: true, dead: true } });
    expect(player.move).toBe('die');
    expect(player.clock).toBe(0);
  });
});

describe('huddleSpots', () => {
  it('has all fourteen players, the offence behind the ball and nobody inside another', () => {
    const spots = huddleSpots('away', 50);
    expect(spots).toHaveLength(14);
    expect(new Set(spots.map((s) => s.id)).size).toBe(14);
    for (const s of spots) {
      if (s.side === 'OFFENSE') expect(s.w).toBeLessThan(60 - 4);
      else expect(s.w).toBeGreaterThan(61);
      for (const other of spots) {
        if (other !== s) expect(Math.hypot(s.u - other.u, s.w - other.w)).toBeGreaterThan(1.7);
      }
    }
    expect(spots.filter((s) => s.team === 'away').every((s) => s.side === 'OFFENSE')).toBe(true);
  });
});
