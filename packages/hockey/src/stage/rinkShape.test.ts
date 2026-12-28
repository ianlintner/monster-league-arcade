import { describe, expect, it } from 'vitest';
import { RINK } from '../sim/types';
import { GOAL_LINE_X } from '../sim/rink';
import {
  CORNER,
  FAR_GOAL,
  HALF_WIDTH,
  LENGTH,
  NEAR_GOAL,
  insideBoards,
  outline,
  toRink,
  toView,
} from './rinkShape';

describe('toView', () => {
  it('puts the net a team attacks at the top, for both teams', () => {
    expect(toView(95, 0, 'home').w).toBeGreaterThan(180);
    expect(toView(-95, 0, 'home').w).toBeLessThan(20);
    expect(toView(-95, 0, 'away').w).toBeGreaterThan(180);
    expect(toView(95, 0, 'away').w).toBeLessThan(20);
  });

  it('keeps left and right as an attacker sees them', () => {
    // Home skates toward +x; its right hand is on +y.
    expect(toView(0, 20, 'home')).toEqual({ u: 20, w: 100 });
    expect(toView(0, 20, 'away')).toEqual({ u: -20, w: 100 });
  });

  it('leaves everything between the ends exactly where the engine has it', () => {
    for (const [x, y] of [
      [0, 0],
      [50, 10],
      [-52, -44],
    ] as const) {
      expect(toView(x, y, 'home')).toEqual({ u: y, w: x + 100 });
    }
  });

  it('gives both nets the room behind them that a real rink has', () => {
    expect(toView(GOAL_LINE_X, 3, 'home')).toEqual({ u: 3, w: FAR_GOAL });
    expect(toView(-GOAL_LINE_X, 3, 'home')).toEqual({ u: 3, w: NEAR_GOAL });
    expect(NEAR_GOAL).toBe(11);
    expect(FAR_GOAL).toBe(LENGTH - 11);
    expect(toView(100, 0, 'home').w).toBe(LENGTH);
  });

  it('keeps the order of things on the way to the net', () => {
    let last = -Infinity;
    for (let x = -100; x <= 100; x += 0.5) {
      const { w } = toView(x, 0, 'home');
      expect(w).toBeGreaterThan(last + 0.3);
      last = w;
    }
  });

  it('bends the square corners of the engine onto the round boards', () => {
    const corner = toView(RINK.length / 2, RINK.width / 2, 'home');
    const middle = { u: HALF_WIDTH - CORNER, w: LENGTH - CORNER };
    expect(Math.hypot(corner.u - middle.u, corner.w - middle.w)).toBeCloseTo(CORNER, 6);
  });

  it('never draws the puck outside the boards, and never makes it jump', () => {
    for (let x = -100; x <= 100; x += 2.5) {
      for (let y = -45; y <= 45; y += 2.5) {
        const here = toView(x, y, 'home');
        expect(insideBoards(here.u, here.w, 1e-6), `${x}, ${y}`).toBe(true);
        const next = toView(Math.min(100, x + 0.1), y, 'home');
        expect(Math.hypot(next.u - here.u, next.w - here.w)).toBeLessThan(0.36);
      }
    }
  });
});

describe('toRink', () => {
  it('turns a direction on screen into the engine’s, for both teams', () => {
    expect(toRink(0, 1, 'home')).toEqual({ x: 1, y: 0 });
    expect(toRink(1, 0, 'home')).toEqual({ x: 0, y: 1 });
    expect(toRink(0, 1, 'away')).toEqual({ x: -1, y: 0 });
    expect(toRink(1, 0, 'away')).toEqual({ x: 0, y: -1 });
  });
});

describe('outline', () => {
  const path = outline();

  it('is a closed loop around the rink with short, even steps', () => {
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1]!, path[i]!];
      const step = Math.hypot(b.u - a.u, b.w - a.w);
      expect(step).toBeGreaterThan(0.2);
      expect(step).toBeLessThan(2.1);
      expect(b.along - a.along).toBeCloseTo(step, 6);
    }
    const [first, last] = [path[0]!, path.at(-1)!];
    expect(Math.hypot(first.u - last.u, first.w - last.w)).toBeLessThan(1e-6);
    const around = 2 * (LENGTH + 2 * HALF_WIDTH) - 8 * CORNER + 2 * Math.PI * CORNER;
    expect(last.along).toBeCloseTo(around, 0);
  });

  it('lies on the edge of the rink', () => {
    for (const { u, w } of path) {
      expect(insideBoards(u, w, 0.1)).toBe(true);
      expect(insideBoards(u, w, -0.1)).toBe(false);
    }
  });
});
