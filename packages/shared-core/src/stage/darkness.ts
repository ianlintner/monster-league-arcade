/** Fading in dots instead of colours, as machines with few colours do it. */
import { toPicture } from './colour9';
import type { Picture } from './picture';

/**
 * Thresholds of an ordered dither, four by four pixels: a pixel changes when the share of the new
 * colour is above its threshold, so any share gives an even pattern.
 */
export const DITHER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (n) => (n + 1) / 17,
);

const BLACK = toPicture(0);

/** Let the picture sink into the dark from one row to another. Below that it is black. */
export function sinkIntoDark({ pixels, width, height }: Picture, from: number, to: number): void {
  for (let y = Math.max(0, Math.ceil(from)); y < height; y++) {
    const share = (y - from) / Math.max(1, to - from);
    const line = y * width;
    if (share >= 1) {
      pixels.fill(BLACK, line, width * height);
      return;
    }
    for (let x = 0; x < width; x++) {
      if (share > DITHER[(y & 3) * 4 + (x & 3)]!) pixels[line + x] = BLACK;
    }
  }
}
