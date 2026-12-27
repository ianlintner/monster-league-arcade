/** Colours of the ice: what each kind of ice pixel looks like in each light and under paint. */
import { colourTable, tableIndex, toPicture } from '@monster-league/shared-core/stage';

export const TONE = {
  VOID: 0,
  /** Ice, dark to light. */
  DEEP: 1,
  SHADE: 2,
  ICE: 3,
  LIGHT: 4,
  SHINE: 5,
  /** Skate cuts: a dark groove and its bright lip. */
  GROOVE: 6,
  LIP: 7,
  /** Flagstones around the rink. */
  JOINT: 8,
  STONE: 9,
  STONE_LIGHT: 10,
} as const;

const ICE = [
  0x000000, 0x92b6db, 0x92b6ff, 0xb6dbff, 0xdbffff, 0xffffff, 0x92b6ff, 0xdbffff, 0x000024,
  0x242449, 0x49496d,
];
/** Paint lies under the ice: solid and even, only the brightest scratches show on top of it. */
const BLUE_LINE = [0, 0x246db6, 0x4992db, 0x4992db, 0x4992ff, 0x92b6ff, 0x246db6, 0x4992ff];
const RED_LINE = [0, 0xb62449, 0xdb496d, 0xdb496d, 0xff496d, 0xff92b6, 0xb62449, 0xff496d];
const CREASE = [0, 0x49b6ff, 0x6ddbff, 0x6ddbff, 0x92dbff, 0xdbffff, 0x49b6ff, 0x92dbff];
const EMBLEM = [0, 0x6d2492, 0x9249b6, 0x9249b6, 0x9249db, 0xb692ff, 0x6d2492, 0x9249db];
const EMBLEM_EYES = [0, 0xdb9224, 0xffb649, 0xffb649, 0xffdb6d, 0xffffdb, 0xdb9224, 0xffdb6d];

/** What night, edge light, floodlight and fire do to ice. */
const LIGHTS = [
  colourTable((r, g, b) => [r * 0.5, g * 0.5, b * 0.68]),
  colourTable((r, g, b) => [r - 1, g - 0.8, b - 0.2]),
  colourTable((r, g, b) => [r, g, b]),
  colourTable((r, g, b) => [r + 1.7, g + 0.3, b - 2.3]),
];

function table(tones: readonly number[]): Uint32Array {
  const lut = new Uint32Array(256).fill(toPicture(0));
  for (let i = 0; i < 256; i++) {
    const colour = tones[i & 15];
    if (colour !== undefined) lut[i] = LIGHTS[(i >> 4) & 3]![tableIndex(toPicture(colour))]!;
  }
  return lut;
}

export const ICE_COLOURS = table(ICE);
export const PAINT = {
  blue: table(BLUE_LINE),
  red: table(RED_LINE),
  crease: table(CREASE),
  emblem: table(EMBLEM),
  eyes: table(EMBLEM_EYES),
} as const;

/** The mirror image of a body in the ice: a little darker and bluer. */
export const MIRROR = colourTable((r, g, b) => [r - 1.1, g - 0.9, b - 0.35]);
