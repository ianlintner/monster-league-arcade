/**
 * Which of today's sheets belongs to which team, and how their colours are lifted for the night
 * field. The zombies are shown under their new name.
 */
import type { FactionId } from '../factions';

export interface OldCast {
  /** File name in the sprites folder, without `.png`; the away kit adds `-away`. */
  readonly sheet: string;
  /** Old colours and what they become, as 0xRRGGBB. */
  readonly repaint: Readonly<Record<number, number>>;
  /** Short name painted into an end zone, and the colours it is painted with. */
  readonly zone: { readonly name: string; readonly field: number; readonly letters: number };
}

/** Outline, bone, pale cloth: the same in every sheet. */
const SHARED = {
  0x0b0711: 0x240024,
  0xf4efe6: 0xffffdb,
  0xd6c7b2: 0xdbdbb6,
  0x968b7d: 0xb69292,
  0xaba7a1: 0xb6b692,
};

export const OLD_CAST: Readonly<Record<FactionId, OldCast>> = {
  reapers: {
    sheet: 'boneyard_reapers',
    repaint: {
      ...SHARED,
      0x2b0938: 0x6d2492,
      0x380c49: 0x9249b6,
      0x1e0627: 0x49006d,
      0x5c5270: 0x6d6d92,
      0x786b92: 0x9292b6,
    },
    zone: { name: 'REAPERS', field: 0x492492, letters: 0xdbdbff },
  },
  deadskins: {
    sheet: 'rotting_deadskins',
    repaint: { ...SHARED, 0x8b1e1e: 0xb62424, 0x611515: 0x6d2400, 0xb52727: 0xdb4924 },
    zone: { name: 'STIFFS', field: 0x922424, letters: 0xdbdb92 },
  },
  nightstalkers: {
    sheet: 'transylvania_nightstalkers',
    repaint: { ...SHARED, 0x110b1a: 0x242449, 0x160e22: 0x49496d, 0x0c0812: 0x240024 },
    zone: { name: 'STALKERS', field: 0x920024, letters: 0xffdb6d },
  },
  ghouls: {
    sheet: 'salem_bayou_ghouls',
    repaint: { ...SHARED, 0x1d362b: 0x244924 },
    zone: { name: 'GHOULS', field: 0x246d49, letters: 0xffb66d },
  },
};
