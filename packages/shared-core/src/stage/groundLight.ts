/**
 * The light on the ground, burnt into the ground picture: each ground pixel carries one of four
 * lights next to its colour number, and the colour table knows what each looks like.
 */
import type { LightMap } from './lightMap';

/** Bits for a ground pixel: far from any lamp, at the edge of the light, in it, next to a fire. */
export const LIGHT = { NIGHT: 0, DIM: 1 << 4, LIT: 2 << 4, FIRE: 3 << 4 } as const;

/** Light changes slowly: look it up every eighth pixel and draw straight lines between. */
const EVERY = 8;

/** Brightness and warmth along one row of ground pixels. */
export class LightRow {
  readonly bright: Float32Array;
  readonly warm: Float32Array;

  constructor(width: number) {
    this.bright = new Float32Array(width);
    this.warm = new Float32Array(width);
  }

  read(light: LightMap, w: number, u0: number, step: number): void {
    const { bright, warm } = this;
    let [b, f] = [light.brightnessAt(u0, w), light.warmthAt(u0, w)];
    for (let i = 0; i < bright.length; i += EVERY) {
      const u = u0 + (i + EVERY) * step;
      const [nextB, nextF] = [light.brightnessAt(u, w), light.warmthAt(u, w)];
      for (let k = 0; k < EVERY && i + k < bright.length; k++) {
        bright[i + k] = b + ((nextB - b) * k) / EVERY;
        warm[i + k] = f + ((nextF - f) * k) / EVERY;
      }
      [b, f] = [nextB, nextF];
    }
  }

  /** The light bits of a pixel. `fray` (about -0.5 to 0.5) roughens the border between lights. */
  bits(i: number, fray: number): number {
    if (this.warm[i]! + fray * 0.5 > 0.5) return LIGHT.FIRE;
    const level = this.bright[i]! + fray * 0.16;
    return level < 0.2 ? LIGHT.NIGHT : level < 0.42 ? LIGHT.DIM : LIGHT.LIT;
  }
}
