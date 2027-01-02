/**
 * Turf colours. A ground pixel stores a tone (dark gap, grass, dirt, ...), the light it lies in
 * and the end zone it belongs to. This file says what that looks like as bare ground and under
 * paint. All colours sit on the console's 9-bit grid.
 *
 * Bits of a ground pixel: tone (0-3), light (4-5), zone (6-7).
 */
import { colourTable, tableIndex, toPicture } from '@monster-league/shared-core/stage';

export const TONE = {
  VOID: 0,
  /** Grass, dark to light. */
  GAP: 1,
  DARK: 2,
  GRASS: 3,
  LIGHT: 4,
  BRIGHT: 5,
  TIP: 6,
  /** Worn earth, dark to light. */
  EARTH_DARK: 7,
  EARTH: 8,
  EARTH_LIGHT: 9,
  /** Small finds. */
  STONE_DARK: 10,
  STONE: 11,
  BONE: 12,
  LEAF: 13,
} as const;

/** Inside the painted end zone at the near and at the far end of the picture. */
export const ZONE = { NONE: 0, NEAR: 1 << 6, FAR: 2 << 6 } as const;

/** The Cursed Graveyard under floodlights: olive grass over brown earth. */
const GRAVEYARD = [
  0x000000, 0x242400, 0x244924, 0x494924, 0x496d24, 0x6d6d24, 0x929249, 0x492424, 0x6d4924,
  0x926d49, 0x494949, 0x929292, 0xdbdbb6, 0x924900,
];
/**
 * Weathered white over each tone: the grass wears it down fleck by fleck. It stays well below the
 * white of a shirt or a bone, so that a player on a line is still the brightest thing there.
 */
const WHITE = [
  0x000000, 0x49496d, 0x92926d, 0xb6b692, 0xdbdbb6, 0xdbdbb6, 0x92926d, 0x926d49, 0xb69292,
  0xdbb692, 0x929292, 0xb6b6b6, 0xffffdb, 0xdb9249,
];
/** The numbers are a shade quieter than the lines. */
const NUMBERS = [
  0x000000, 0x494924, 0x6d6d49, 0x92926d, 0xb6b692, 0xb6b692, 0x92926d, 0x6d4949, 0x926d6d,
  0xb69292, 0x929292, 0x929292, 0xdbdbb6, 0xb66d49,
];
/** Television lines: where the play starts and where a first down is. */
const SCRIMMAGE = [
  0x000000, 0x246d92, 0x246db6, 0x2492db, 0x2492db, 0x49b6db, 0x929249, 0x246db6, 0x2492db,
  0x49b6db, 0x2492db, 0x49b6db, 0x92dbff, 0x2492db,
];
const FIRST_DOWN = [
  0x000000, 0x926d00, 0xb69200, 0xdbb624, 0xdbb624, 0xffdb49, 0x929249, 0xb69200, 0xdbb624,
  0xffdb49, 0xdbb624, 0xffdb49, 0xffff92, 0xdbb624,
];

/** What night, edge light and fire do to a colour. */
const LIGHTS = [
  colourTable((r, g, b) => [r * 0.45, g * 0.4, b * 0.6 + 0.5]),
  // Shade keeps grass green and earth brown; only bright paint gets greyer.
  colourTable((r, g, b) => {
    if (Math.max(r, g, b) > 4) return [r - 1, g - 1, b - 0.5];
    return [r - 1, r > g ? g - 0.6 : g - 0.2, b];
  }),
  colourTable((r, g, b) => [r, g, b]),
  colourTable((r, g, b) => [r * 1.15 + 1.1, g * 1.05 + 0.3, b * 0.7]),
];

type Tones = readonly number[];
const LIT = LIGHTS[2]!;

/** A colour table with the same drawing in every light and zone. */
function table(tones: Tones, lights = LIGHTS): Uint32Array {
  const lut = new Uint32Array(256).fill(toPicture(0));
  for (let i = 0; i < 256; i++) {
    const colour = tones[i & 15];
    if (colour !== undefined) lut[i] = lights[(i >> 4) & 3]![tableIndex(toPicture(colour))]!;
  }
  return lut;
}

const luminance = (rgb: number): number =>
  (((rgb >> 16) & 255) * 0.3 + ((rgb >> 8) & 255) * 0.59 + (rgb & 255) * 0.11) / 255;

/** Grass painted in a team colour: the paint's hue with the light and dark of the grass. */
function stained(ground: Tones, paint: number, cover: number): number[] {
  return ground.map((colour, tone) => {
    if (tone === TONE.VOID || tone >= TONE.STONE_DARK) return colour;
    const light = 0.45 + luminance(colour) * 2.1;
    const channel = (shift: number): number => {
      const bare = (colour >> shift) & 255;
      const wet = Math.min(255, ((paint >> shift) & 255) * light);
      return Math.round(bare + (wet - bare) * cover) << shift;
    };
    return channel(16) | channel(8) | channel(0);
  });
}

export interface ZonePaint {
  /** Colour of the end zone and of the name written in it, as 0xRRGGBB. */
  readonly field: number;
  readonly letters: number;
}

/** Colour table for the bare field, with an end zone for each team. */
export function turfTable(near: ZonePaint, far: ZonePaint): Uint32Array {
  const lut = table(GRAVEYARD);
  for (const [zone, paint] of [
    [ZONE.NEAR, near],
    [ZONE.FAR, far],
  ] as const) {
    const painted = table(stained(GRAVEYARD, paint.field, 0.8));
    lut.set(painted.subarray(zone, zone + 64), zone);
  }
  return lut;
}

/** Colour table for a team name in an end zone. */
export function letterTable(paint: ZonePaint): Uint32Array {
  return table(stained(GRAVEYARD, paint.letters, 0.92));
}

/**
 * A pool or a burnt spot: the drawing of the grass in three colours, so its edge stays ragged.
 * `glows` ones are as bright in the dark.
 */
export function poolTable(dark: number, middle: number, light: number, glows = false): Uint32Array {
  const three = GRAVEYARD.map((colour, tone) =>
    tone <= TONE.DARK || tone === TONE.EARTH_DARK || tone === TONE.STONE_DARK
      ? dark
      : tone >= TONE.BRIGHT && luminance(colour) > 0.45
        ? light
        : middle,
  );
  return table(three, glows ? [LIT, LIT, LIT, LIT] : LIGHTS);
}

export const WHITE_PAINT = table(WHITE);
export const NUMBER_PAINT = table(NUMBERS);
/** Television lines glow by themselves: the light does not touch them. */
export const SCRIMMAGE_PAINT = table(SCRIMMAGE, [LIT, LIT, LIT, LIT]);
export const FIRST_DOWN_PAINT = table(FIRST_DOWN, [LIT, LIT, LIT, LIT]);
