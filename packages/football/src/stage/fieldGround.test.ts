/** The grass: wild at the edges, quiet where the plays are run, so that the players stand out. */
import { describe, expect, it } from 'vitest';
import { GroundView, LightMap } from '@monster-league/shared-core/stage';
import { GROUND, createFieldGround } from './fieldGround';
import { TONE, turfTable } from './turf';

const view = new GroundView({
  width: 480,
  height: 270,
  nearScale: 9.4,
  tilt: 0.72,
  farRatio: 0.55,
});
const paint = { name: 'TEST', field: 0x492492, letters: 0xdbdbb6 };

/** How much neighbouring pixels of grass differ in brightness, between two distances from the middle. */
function contrast(from: number, to: number): number {
  const ground = createFieldGround(new LightMap(1, []), view);
  const colours = turfTable(paint, paint);
  const { texels, width, perU, perW, need } = ground.levels[0]!;
  const luma = (c: number): number =>
    0.299 * (c & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * ((c >> 16) & 255);
  const grass = (texel: number): boolean => (texel & 15) >= TONE.GAP && (texel & 15) <= TONE.TIP;
  let [sum, pairs] = [0, 0];
  for (let row = Math.floor((20 - GROUND.w0) * perW); row < (60 - GROUND.w0) * perW; row++) {
    need!(row);
    for (let column = 1; column < width; column++) {
      const off = Math.abs(GROUND.u0 + column / perU);
      if (off < from || off >= to) continue;
      const [a, b] = [texels[row * width + column - 1]!, texels[row * width + column]!];
      if (!grass(a) || !grass(b)) continue;
      sum += Math.abs(luma(colours[a]!) - luma(colours[b]!));
      pairs++;
    }
  }
  return sum / pairs;
}

describe('the grass', () => {
  it('has about a fifth less contrast where the players run than at the edges', () => {
    const [middle, edge] = [contrast(0, 12), contrast(23, 26.6)];
    expect(middle / edge).toBeLessThan(0.85);
    expect(middle / edge, 'but it is still grass').toBeGreaterThan(0.7);
  });
});
