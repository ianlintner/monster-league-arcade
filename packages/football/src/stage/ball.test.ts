import { describe, expect, it } from 'vitest';
import { SIZE_STEPS } from '@monster-league/shared-core/stage';
import { ballAt, type BallPlace } from './ball';

const WAYS = ['lying', 'upright', 'flying'] as const;
const LIGHT = 0xffffdb;

const drawings = (how: BallPlace['how']) =>
  SIZE_STEPS.flatMap((_, size) =>
    [0, 0.07, 0.13, 0.2].map((time) => {
      const ball = ballAt({ u: 0, w: 0, lift: 0, how }, time);
      return { frame: ball.drawing(size).frame, colours: ball.kit.bands[2]! };
    }),
  );

describe('ballAt', () => {
  it.each(WAYS)('has a light rim all around it at every size when %s', (how) => {
    for (const { frame, colours } of drawings(how)) {
      const { width, height, pixels } = frame;
      const at = (x: number, y: number): number =>
        x < 0 || y < 0 || x >= width || y >= height ? 0 : pixels[y * width + x]!;
      let rim = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (at(x, y) === 0) continue;
          const edge = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].includes(0);
          if (!edge) continue;
          const [r, g, b] = [0, 8, 16].map((shift) => (colours[at(x, y)]! >> shift) & 255);
          expect(((r! << 16) | (g! << 8) | b!) >>> 0, `${x},${y}`).toBe(LIGHT);
          rim++;
        }
      }
      expect(rim).toBeGreaterThan(16);
    }
  });

  it('is as big as a helmet where the action is, and gets smaller with distance', () => {
    for (const how of ['lying', 'upright'] as const) {
      const lengths = SIZE_STEPS.map((_, size) => {
        const { width, height } = ballAt({ u: 0, w: 0, lift: 0, how }, 0).drawing(size).frame;
        return Math.max(width, height);
      });
      expect(lengths[0]).toBeGreaterThanOrEqual(14);
      expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
      expect(lengths.at(-1)).toBeGreaterThanOrEqual(8);
    }
  });

  it('stands in a raised hand and lies everywhere else', () => {
    const { frame: raised } = drawings('upright')[0]!;
    const { frame: lying } = drawings('lying')[0]!;
    expect(raised.height).toBeGreaterThan(raised.width);
    expect(lying.width).toBeGreaterThan(lying.height);
  });

  it('turns while it flies, and only then', () => {
    const shapes = (how: BallPlace['how']): number =>
      new Set(
        drawings(how)
          .slice(0, 4)
          .map(({ frame }) => frame.pixels.join()),
      ).size;
    expect(shapes('flying')).toBeGreaterThan(2);
    expect(shapes('lying')).toBe(1);
  });
});
