import { describe, expect, it } from 'vitest';
import { toPicture } from './colour9';
import { DITHER, sinkIntoDark } from './darkness';
import { Picture } from './picture';

const GRASS = toPicture(0x494924);
const BLACK = toPicture(0);

function sunk(from: number, to: number): number[] {
  const picture = new Picture(64, 100);
  picture.pixels.fill(GRASS);
  sinkIntoDark(picture, from, to);
  return Array.from(
    { length: 100 },
    (_, y) => picture.pixels.subarray(y * 64, y * 64 + 64).filter((p) => p === BLACK).length / 64,
  );
}

describe('sinkIntoDark', () => {
  it('leaves everything above alone, is black below, and gets darker in between', () => {
    const dark = sunk(40, 80);
    expect(Math.max(...dark.slice(0, 41))).toBe(0);
    expect(Math.min(...dark.slice(80))).toBe(1);
    // Four rows make one step of the pattern.
    const steps = Array.from({ length: 10 }, (_, i) =>
      dark.slice(40 + i * 4, 44 + i * 4).reduce((sum, share) => sum + share, 0),
    );
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps[0]).toBeLessThan(0.5);
    expect(steps[9]).toBeGreaterThan(3.3);
  });

  it('does nothing below the picture and all of it above', () => {
    expect(sunk(120, 140).every((share) => share === 0)).toBe(true);
    expect(sunk(-50, -10).every((share) => share === 1)).toBe(true);
  });
});

describe('DITHER', () => {
  it('has sixteen different steps between none and all', () => {
    expect(new Set(DITHER).size).toBe(16);
    expect(Math.min(...DITHER)).toBeGreaterThan(0);
    expect(Math.max(...DITHER)).toBeLessThan(1);
  });
});
