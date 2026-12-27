/**
 * Console colours. Every channel is one of eight levels (STYLE.md: a 9-bit grid), so a colour is
 * written as three digits from 0 to 7: `ink('750')` is full red, five sevenths green, no blue.
 * A packed colour is one little-endian RGBA word, ready for `ImageData`. 0 means clear.
 */
export const LEVELS = [0, 36, 73, 109, 146, 182, 219, 255] as const;

export type Ink = number;

/** Three octal digits to a packed, opaque colour. */
export function ink(code: string): Ink {
  if (!/^[0-7]{3}$/.test(code)) throw new Error(`Not a console colour: ${code}`);
  const [r, g, b] = [...code].map((d) => LEVELS[Number(d)]!) as [number, number, number];
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** Pack 0-255 channels (used when reading picture files). */
export function pack(r: number, g: number, b: number): Ink {
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** True for a clear pixel or an opaque colour that sits on the console grid. */
export function onGrid(c: Ink): boolean {
  if (c === 0) return true;
  if (c >>> 24 !== 255) return false;
  return [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].every((v) =>
    (LEVELS as readonly number[]).includes(v),
  );
}

/** Channel value to its level 0-7. */
const STEP = Uint8Array.from({ length: 256 }, (_, v) => Math.round((v * 7) / 255));

/** Darken (negative) or lighten a packed colour by whole levels, staying on the grid. */
export function shift(c: Ink, by: number): Ink {
  if (c === 0) return 0;
  const f = (v: number): number => LEVELS[Math.max(0, Math.min(7, STEP[v]! + by))]!;
  return pack(f(c & 255), f((c >>> 8) & 255), f((c >>> 16) & 255));
}

/** Raise (or lower) the channels separately by whole levels. */
export function tinted(c: Ink, add: readonly [number, number, number]): Ink {
  const f = (v: number, by: number): number => LEVELS[Math.max(0, Math.min(7, STEP[v]! + by))]!;
  return pack(f(c & 255, add[0]), f((c >>> 8) & 255, add[1]), f((c >>> 16) & 255, add[2]));
}

/** A colour as chalk shows it: a third of the way to white. */
export function chalky(c: Ink): Ink {
  const f = (v: number): number => LEVELS[STEP[v]! + Math.round((7 - STEP[v]!) * 0.35)]!;
  return pack(f(c & 255), f((c >>> 8) & 255), f((c >>> 16) & 255));
}

const ramp = (...codes: string[]): readonly Ink[] => codes.map(ink);

/** Shared materials, light to dark. */
export const BLACK = ink('000');
export const PLUM = ink('101');
export const PIT = ink('111');
export const BONE = ramp('777', '776', '765', '654', '543', '432', '322', '211');
export const IRON = ramp('765', '655', '654', '544', '433', '322', '222', '211');
export const GOLD = ramp('777', '775', '762', '750', '640', '520', '310', '200');
/** Chalk board: turf, lighter fleck, darker fleck, faded paint. */
export const BOARD = ramp('020', '121', '010', '343', '232');

export interface TeamInk {
  /** Deep to bright, for bars, stripes and card backs. */
  ramp: readonly Ink[];
  /** The team's spark colour: bar tips, eyes. */
  spark: Ink;
}

/** Badge colours by slot, as on the target pictures: ring, dark side. */
export const SLOT_INK = {
  A: { ring: ink('260'), dark: ink('130') },
  B: { ring: ink('710'), dark: ink('400') },
  C: { ring: ink('760'), dark: ink('430') },
  START: { ring: ink('665'), dark: ink('322') },
} as const;
