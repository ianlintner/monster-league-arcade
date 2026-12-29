import { describe, expect, it } from 'vitest';
import { Mover, facingOf } from './mover';

const PACE = { stride: 2.6, standing: 0.7, pace: 9.5 };
const mover = (u = 0, w = 0): Mover => new Mover(PACE, { u, w, facing: 0 });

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

describe('Mover', () => {
  it('gives every body its own rhythm, so a team never breathes or runs in lockstep', () => {
    const names = ['home-QB', 'home-RB1', 'away-DL1', 'away-DL2', 'away-DL3', 'away-0', 'away-1'];
    const bodies = names.map((name) => new Mover(PACE, { u: 0, w: 0, facing: 0 }, name));
    const kinds = (read: (body: Mover) => number): number =>
      new Set(bodies.map((body) => read(body).toFixed(2))).size;
    for (const body of bodies) body.act('stand', 1);
    expect(kinds(({ pose }) => pose.clock)).toBe(names.length);
    expect(kinds(({ pose }) => pose.strides % 1)).toBe(names.length);
    // A fall starts at its beginning for everybody.
    for (const body of bodies) body.act('fall', 0.1);
    expect(kinds(({ pose }) => pose.clock)).toBe(1);
  });

  it('walks to a place, faces the way it goes and stops there', () => {
    const body = mover();
    let quickest = 0;
    for (let i = 0; i < 120; i++) {
      body.walkTo(4, 0, 1 / 60);
      quickest = Math.max(quickest, body.speed);
      if (i === 10) expect(body.facing).toBe(2);
    }
    expect(Math.hypot(body.u - 4, body.w)).toBeLessThan(0.05);
    expect(quickest).toBeLessThanOrEqual(PACE.pace + 1e-6);
    expect(body.speed).toBeLessThan(PACE.standing);
  });

  it('is exactly where the engine has it soon after a walk, without a jump', () => {
    const body = mover(3, -5);
    body.walkTo(3, 0, 1 / 60);
    let last = body.w;
    for (let i = 1; i <= 40; i++) {
      body.follow(0, i * 0.1, 1 / 60);
      expect(Math.abs(body.w - last)).toBeLessThan(1.4);
      last = body.w;
    }
    expect(body.w).toBeCloseTo(4, 2);
    expect(body.u).toBeCloseTo(0, 2);
  });

  it('takes no steps while somebody else pushes it', () => {
    const body = mover();
    body.follow(0, 0, 1 / 60);
    const { strides, facing } = body;
    for (let i = 1; i <= 30; i++) body.follow(i * 0.1, 0, 1 / 60, { u: 0.1, w: 0 });
    expect(body.u).toBeCloseTo(3);
    expect(body).toMatchObject({ strides, facing });
    expect(body.speed).toBeCloseTo(0);
  });

  it('takes one run cycle per stride, so feet do not slide', () => {
    const body = mover();
    for (let i = 1; i <= 100; i++) body.follow(0, i * 0.13, 1 / 60);
    expect(body.strides).toBeCloseTo(13 / 2.6, 1);
  });

  it('starts the clock of a move when the move changes', () => {
    const body = mover();
    body.act('run', 0.1);
    body.act('run', 0.1);
    expect(body.clock).toBeCloseTo(0.1);
    body.act('fall', 0.1);
    expect(body.pose).toMatchObject({ move: 'fall', clock: 0 });
  });
});
