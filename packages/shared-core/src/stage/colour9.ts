/**
 * Colours on the console's 9-bit grid: every channel is one of eight levels.
 *
 * The picture is 32-bit in memory (little-endian ABGR, the layout of canvas image data), but only
 * these 512 colours ever reach it. That makes colour maths a table: shade, tint and glow are
 * `Uint32Array(512)` lookups that take a grid colour to another grid colour.
 */

/** The eight levels of a channel. */
export const LEVELS = [0, 36, 73, 109, 146, 182, 219, 255] as const;

/** A colour as `0xRRGGBB`. */
export type Rgb = number;

export function nearestLevel(channel: number): number {
  let best = 0;
  for (let i = 1; i < LEVELS.length; i++) {
    if (Math.abs(LEVELS[i]! - channel) < Math.abs(LEVELS[best]! - channel)) best = i;
  }
  return best;
}

/** Pack three channel levels (0..7) into a picture colour. */
export function fromLevels(r: number, g: number, b: number): number {
  const clamp = (v: number): number => Math.max(0, Math.min(7, Math.round(v)));
  const [cr, cg, cb] = [LEVELS[clamp(r)]!, LEVELS[clamp(g)]!, LEVELS[clamp(b)]!];
  return (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;
}

/** The picture colour nearest to `0xRRGGBB`. */
export function toPicture(rgb: Rgb): number {
  return fromLevels(
    nearestLevel((rgb >> 16) & 0xff),
    nearestLevel((rgb >> 8) & 0xff),
    nearestLevel(rgb & 0xff),
  );
}

/** Channel levels (0..7) of a picture colour. */
export function levelsOf(colour: number): [r: number, g: number, b: number] {
  return [(colour >> 5) & 7, (colour >> 13) & 7, (colour >> 21) & 7];
}

/** Position of a picture colour in a 512-entry colour table. */
export function tableIndex(colour: number): number {
  return ((colour >> 5) & 7) | ((colour >> 10) & 0x38) | ((colour >> 15) & 0x1c0);
}

/** Build a colour table from a rule on channel levels. */
export function colourTable(
  rule: (r: number, g: number, b: number) => readonly [number, number, number],
): Uint32Array {
  const table = new Uint32Array(512);
  for (let i = 0; i < 512; i++) {
    const [r, g, b] = rule(i & 7, (i >> 3) & 7, (i >> 6) & 7);
    table[i] = fromLevels(r, g, b);
  }
  return table;
}

/** Contact shadow: a little over half as bright, leaning to night purple. */
export const SHADOW_TABLE = colourTable((r, g, b) => [r * 0.42, g * 0.38, b * 0.5 + 0.55]);

/** Warm light from fire: lifts red most, then green. */
export const GLOW_TABLE = colourTable((r, g, b) => [r + 1.5, g + 0.75, b]);
