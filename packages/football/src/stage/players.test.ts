import { describe, expect, it } from 'vitest';
import type { LiveActorState } from '../field/LivePlay';
import { Player, huddleSpots, spotOf } from './players';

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
  it.each(['home', 'away'] as const)('puts both teams beside the ball of the %s team', (ball) => {
    const spots = huddleSpots(ball, 50);
    expect(spots).toHaveLength(14);
    expect(new Set(spots.map((s) => s.id)).size).toBe(14);
    for (const s of spots) {
      // the home team is on the left, as in the score, whoever has the ball
      expect(Math.sign(s.u), s.id).toBe(s.team === 'home' ? -1 : 1);
      expect(s.side, s.id).toBe(s.team === ball ? 'OFFENSE' : 'DEFENSE');
      expect(Math.abs(s.w - 60), s.id).toBeLessThan(5);
      for (const other of spots) {
        if (other !== s) expect(Math.hypot(s.u - other.u, s.w - other.w)).toBeGreaterThan(1.7);
      }
    }
  });

  it('has everybody look at the one who calls the play, in the middle of his huddle', () => {
    const spots = huddleSpots('home', 30);
    for (const team of ['home', 'away'] as const) {
      const all = spots.filter((s) => s.team === team);
      const middle = {
        u: all.reduce((sum, { u }) => sum + u, 0) / all.length,
        w: all.reduce((sum, { w }) => sum + w, 0) / all.length,
      };
      expect(new Set(all.map(({ facing }) => facing)).size).toBeGreaterThan(4);
      for (const { u, w, facing, id } of all) {
        const turn = (facing * Math.PI) / 4;
        const way = [middle.u - u, middle.w - w] as const;
        const toward = (Math.sin(turn) * way[0] + Math.cos(turn) * way[1]) / Math.hypot(...way);
        expect(toward, id).toBeGreaterThan(0.75);
      }
    }
  });
});
