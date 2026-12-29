// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ballInHand, ballPlace } from '../tools/stage/ball-in-hand.mjs';

/** Two facings of two frames each, at two sizes: x, y and whether the ball is in front. */
const frame = (x, y, how) => [0, 0, 1, 1, 0, 0, x, y, how];
const note = {
  moves: { stance: { ms: [100, 100] } },
  sizes: {
    1: {
      frames: {
        stance: [
          ...frame(24, -44, 0),
          ...frame(23, -43, 0),
          ...frame(10, -40, 1),
          ...frame(9, -39, 2),
        ],
      },
    },
    0.88: {
      frames: {
        stance: [
          ...frame(21, -40, 0),
          ...frame(20, -39, 0),
          ...frame(8, -35, 1),
          ...frame(7, -34, 2),
        ],
      },
    },
  },
};
const at = (facing, number, sizeStep = 1) =>
  ballInHand(note, { move: 'stance', facing, number, sizeStep });

describe('the ball in a hand, for the line-up picture', () => {
  it('comes from the picture that is drawn, at its own size', () => {
    expect(at(0, 0, 1)).toEqual({ x: 24, y: -44, behind: true });
    expect(at(0, 0, 0.88)).toEqual({ x: 21, y: -40, behind: true });
    expect(at(0, 3)).toEqual({ x: 23, y: -43, behind: true });
    expect(at(1, 0)).toEqual({ x: 10, y: -40, behind: false });
  });

  it('is not added to a picture that has it already', () => {
    expect(at(1, 1)).toBeNull();
  });

  it('lands on those pixels wherever the man stands, behind him or in front', () => {
    const [scale, grip] = [9.5, 3];
    for (const behind of [true, false]) {
      const place = ballPlace({ x: 24, y: -44, behind }, { u: -0.6, w: 40 }, scale, grip);
      expect((place.u - -0.6) * scale).toBeCloseTo(24);
      expect(place.lift * scale).toBeCloseTo(44 - grip);
      expect(place.onTop).toBe(!behind);
      expect(place.w > 40).toBe(behind);
    }
  });
});

describe('the ball in the shipped sheets', () => {
  const passer = JSON.parse(
    readFileSync(new URL('../public/assets/characters/skeleton-qb.json', import.meta.url)),
  );
  const sizes = Object.keys(passer.sizes).map(Number);
  const ball = (move, facing, sizeStep) =>
    ballInHand(passer, { move, facing, number: 0, sizeStep });

  it('is in the picture of a man who carries it, so none is added', () => {
    for (const size of sizes) {
      for (let facing = 0; facing < 8; facing++) expect(ball('carry', facing, size)).toBeNull();
    }
  });

  it('shrinks with the drawn size', () => {
    for (let facing = 0; facing < 8; facing++) {
      const full = ball('stance', facing, 1);
      for (const size of sizes) {
        const small = ball('stance', facing, size);
        expect(Math.abs(small.x - full.x * size)).toBeLessThanOrEqual(2);
        expect(Math.abs(small.y - full.y * size)).toBeLessThanOrEqual(2);
      }
    }
  });
});
