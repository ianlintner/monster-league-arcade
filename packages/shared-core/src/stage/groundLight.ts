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
  /** Both, where they are looked up. */
  private readonly posts: readonly [Float64Array, Float64Array];

  constructor(width: number) {
    this.bright = new Float32Array(width);
    this.warm = new Float32Array(width);
    const count = Math.ceil(width / EVERY) + 1;
    this.posts = [new Float64Array(count), new Float64Array(count)];
  }

  read(light: LightMap, w: number, u0: number, step: number): void {
    const { bright, warm, posts } = this;
    const [b, f] = posts;
    light.along(w, u0, EVERY * step, b, f);
    for (let post = 0, i = 0; i < bright.length; post++) {
      const [riseB, riseF] = [b[post + 1]! - b[post]!, f[post + 1]! - f[post]!];
      for (let k = 0; k < EVERY && i < bright.length; k++, i++) {
        bright[i] = b[post]! + (riseB * k) / EVERY;
        warm[i] = f[post]! + (riseF * k) / EVERY;
      }
    }
  }

  /** The light bits of a pixel. `fray` (about -0.5 to 0.5) roughens the border between lights. */
  bits(i: number, fray: number): number {
    if (this.warm[i]! + fray * 0.5 > 0.5) return LIGHT.FIRE;
    const level = this.bright[i]! + fray * 0.16;
    return level < 0.2 ? LIGHT.NIGHT : level < 0.42 ? LIGHT.DIM : LIGHT.LIT;
  }
}
