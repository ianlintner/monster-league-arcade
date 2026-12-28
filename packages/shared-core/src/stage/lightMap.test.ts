import { describe, expect, it } from 'vitest';
import { LightMap, type Lamp } from './lightMap';
import { randomSource } from './groundBrush';

describe('the light along a row', () => {
  it('is the same as at each of its spots', () => {
    const random = randomSource(11);
    const lamps = Array.from({ length: 30 }, (): Lamp => ({
      u: random() * 100 - 50,
      w: random() * 120,
      reachU: 3 + random() * 20,
      reachW: 3 + random() * 20,
      strength: random(),
      warm: random() < 0.5,
    }));
    const light = new LightMap(0.12, lamps);
    const [bright, warm] = [new Float64Array(41), new Float64Array(41)];
    for (let w = -10; w < 130; w += 3.7) {
      light.along(w, -50, 2.5, bright, warm);
      bright.forEach((level, i) => {
        expect(level).toBe(light.brightnessAt(-50 + i * 2.5, w));
        expect(warm[i]).toBe(light.warmthAt(-50 + i * 2.5, w));
      });
    }
  });
});
