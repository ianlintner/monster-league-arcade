/**
 * One light map per arena: how bright each part of the ground is, and where fire warms it.
 *
 * Brightness runs from 0 (night) to 1 (full floodlight). The ground is drawn with it once, and
 * every body on the ground asks for its band, so players and grass are lit by the same lamps.
 */
import { colourTable } from './colour9';

export interface Lamp {
  readonly u: number;
  readonly w: number;
  /** Reach in ground units across and ahead. */
  readonly reachU: number;
  readonly reachW: number;
  /** Added brightness in the middle. */
  readonly strength: number;
  /** Fire instead of floodlight: adds warmth, not only brightness. */
  readonly warm?: boolean;
}

/** Brightness bands for bodies, darkest first. */
export const LIGHT_BANDS = 4;

/** Colour tables for the bands: what a body in that light looks like. */
export const BAND_TABLES: readonly Uint32Array[] = [
  colourTable((r, g, b) => [r - 1.6, g - 1.6, b - 0.8]),
  colourTable((r, g, b) => [r - 0.8, g - 0.7, b - 0.3]),
  colourTable((r, g, b) => [r, g, b]),
  colourTable((r, g, b) => [r + (r > 3 ? 0.7 : 0), g + (g > 3 ? 0.7 : 0), b + (b > 4 ? 0.6 : 0)]),
];

export class LightMap {
  readonly ambient: number;
  readonly lamps: readonly Lamp[];

  constructor(ambient: number, lamps: readonly Lamp[]) {
    this.ambient = ambient;
    this.lamps = lamps;
  }

  brightnessAt(u: number, w: number): number {
    let sum = this.ambient;
    for (const lamp of this.lamps) if (!lamp.warm) sum += reach(lamp, u, w) * lamp.strength;
    return Math.max(0, Math.min(1, sum));
  }

  /** How much firelight falls on a spot, 0 to 1. */
  warmthAt(u: number, w: number): number {
    let sum = 0;
    for (const lamp of this.lamps) if (lamp.warm) sum += reach(lamp, u, w) * lamp.strength;
    return Math.min(1, sum);
  }

  /**
   * Brightness and warmth of evenly spaced spots in one row: the same as asking for each of them,
   * without asking every lamp of the stadium every time.
   */
  along(w: number, u0: number, step: number, bright: Float64Array, warm: Float64Array): void {
    bright.fill(this.ambient);
    warm.fill(0);
    for (const lamp of this.lamps) {
      if (Math.abs(w - lamp.w) >= lamp.reachW) continue;
      const sums = lamp.warm ? warm : bright;
      for (let i = 0; i < sums.length; i++) {
        sums[i]! += reach(lamp, u0 + i * step, w) * lamp.strength;
      }
    }
    for (let i = 0; i < bright.length; i++) {
      bright[i] = Math.max(0, Math.min(1, bright[i]!));
      warm[i] = Math.min(1, warm[i]!);
    }
  }

  /**
   * The band for a body standing at a spot. Pass the band it had: it changes only when the light
   * has clearly changed, so nobody flickers on the border between two bands.
   */
  bandAt(u: number, w: number, before = -1): number {
    const level = this.brightnessAt(u, w) * LIGHT_BANDS;
    if (before >= 0 && level > before - 0.15 && level < before + 1.15) return before;
    return Math.max(0, Math.min(LIGHT_BANDS - 1, Math.floor(level)));
  }
}

/** Soft round falloff: 1 under the lamp, 0 at the end of its reach. */
function reach(lamp: Lamp, u: number, w: number): number {
  const du = (u - lamp.u) / lamp.reachU;
  const dw = (w - lamp.w) / lamp.reachW;
  const d = du * du + dw * dw;
  return d >= 1 ? 0 : (1 - d) * (1 - d);
}
