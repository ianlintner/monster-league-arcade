import { describe, expect, it } from 'vitest';
import { SIZE_STEPS } from '@monster-league/shared-core/stage';
import { GRAVE, GRAVES, GRAVE_REACH } from './grave';

const sizes = SIZE_STEPS.map((size, step) => ({ size, step }));

/** Colour number of a drawing at a distance from the middle of the pit, or 0 outside it. */
function at(frame: (typeof GRAVES)[0][0], x: number, y: number): number {
  const [column, row] = [Math.round(frame.footX + x), Math.round(frame.footY + y)];
  if (column < 0 || row < 0 || column >= frame.width || row >= frame.height) return 0;
  return frame.pixels[row * frame.width + column]!;
}

describe('the open grave', () => {
  it.each(sizes)('gapes as wide as it is deadly (size $size)', ({ size, step }) => {
    const frame = GRAVES[0]![step]!;
    const [reachX, reachY] = [GRAVE_REACH.x * size, GRAVE_REACH.y * size];
    let [open, all] = [0, 0];
    for (let y = -reachY; y <= reachY; y++) {
      for (let x = -reachX; x <= reachX; x++) {
        if ((x / reachX) ** 2 + (y / reachY) ** 2 > 1) continue;
        all++;
        if (at(frame, x, y) >= GRAVE.PIT) open++;
      }
    }
    expect(open / all).toBeGreaterThan(0.8);
  });

  it.each(sizes)('has earth thrown up all around the pit (size $size)', ({ size, step }) => {
    const frame = GRAVES[0]![step]!;
    for (let turn = 0; turn < 24; turn++) {
      const [dx, dy] = [Math.cos((turn * Math.PI) / 12), Math.sin((turn * Math.PI) / 12)];
      const seen = new Set<number>();
      for (let far = GRAVE_REACH.y * size * 0.6; far < frame.width; far++) {
        seen.add(at(frame, dx * far, dy * far));
      }
      const earth = [GRAVE.SHADE, GRAVE.EARTH, GRAVE.LIGHT].some((tone) => seen.has(tone));
      expect(earth, `direction ${turn * 15}`).toBe(true);
    }
  });

  it.each(sizes)('has a hand that opens and closes (size $size)', ({ step }) => {
    const [open, closed] = [GRAVES[0]![step]!, GRAVES[1]![step]!];
    const bones = (frame: typeof open): number =>
      frame.pixels.reduce((n, colour) => n + (colour >= GRAVE.BONE_SHADE ? 1 : 0), 0);
    expect(bones(open)).toBeGreaterThan(bones(closed));
    expect(bones(closed)).toBeGreaterThan(12);
  });
});
