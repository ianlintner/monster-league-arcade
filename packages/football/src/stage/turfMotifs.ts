/**
 * The small drawings on the football field, one letter per pixel. Each of the four levels of detail
 * has its own set: whole tufts near the camera, two or three pixels far away.
 */
import type { Motif } from '@monster-league/shared-core/stage';
import { TONE } from './turf';

/** What the letters mean. */
export const INK: Readonly<Record<string, number>> = {
  g: TONE.GAP,
  d: TONE.DARK,
  m: TONE.GRASS,
  l: TONE.LIGHT,
  b: TONE.BRIGHT,
  t: TONE.TIP,
  x: TONE.EARTH_DARK,
  e: TONE.EARTH,
  h: TONE.EARTH_LIGHT,
  s: TONE.STONE,
  k: TONE.STONE_DARK,
  w: TONE.BONE,
  o: TONE.LEAF,
};

/**
 * Where the players run, the grass is quieter: fewer flecks, and tufts that are only drawn in their
 * darker tones.
 */
export const CALM = {
  flecks: 0.07,
  ink: { ...INK, b: TONE.LIGHT, t: TONE.LIGHT, l: TONE.GRASS, h: TONE.EARTH, g: TONE.DARK },
} as const;

/** Tufts: bright tips to the upper left, a green body, a dark foot. */
export const GRASS_MOTIFS: readonly (readonly Motif[])[] = [
  [
    ['..b...', 'b.bl.b', '.bll.l', '.lllb.', '..ddd.'],
    ['.t..b.', '.bl.l.', 'b.lll.', '.lldd.', '..d...'],
    ['b...b.', '.b.bl.', '.lllll', '..dddd'],
    ['...b..', '.b.l.b', '..lll.', '.dddd.'],
    ['b..b', '.bl.', '.lld', '..d.'],
    ['.b.', 'bl.', '.ld'],
    ['bl..', '.lll', '..dd'],
    ['.bb..', 'llll.', '..ddd'],
    ['llll.', '.lllll'],
    ['ddd..', '.dddd'],
    ['.ddd', 'dd..'],
    ['gg.', '.gg'],
  ],
  [
    ['.b..', 'bl.b', '.lll', '.dd.'],
    ['b.b.', '.ll.', '.ldd'],
    ['.b.', 'bll', '.dd'],
    ['b..', '.ll', '.d.'],
    ['lll.', '.lll'],
    ['bl', '.d'],
    ['ddd', '.dd'],
    ['.dd', 'd..'],
    ['gg'],
  ],
  [['.b.', 'll.', '.d.'], ['b.', 'll'], ['lll', '.ll'], ['ll', '.d'], ['dd', '.d'], ['ddd']],
  [['bl', '.d'], ['ll'], ['lll'], ['dd'], ['d']],
];

/** Clods, heel marks and scrapes in bare earth. */
export const EARTH_MOTIFS: readonly (readonly Motif[])[] = [
  [
    ['.hh..', 'heee.', '.xxxx'],
    ['hh.', '.xx'],
    ['xxxxx..', '..xxxxx'],
    ['xx..xx', 'h...h.'],
    ['.xxx', 'xxhh'],
    ['..xxx', 'xxx..'],
    ['hhhh', '.x..'],
    ['..l..', '.lbl.', 'dlld.'],
    ['.b.', 'll.', '.dd'],
  ],
  [['hh.', '.xxx'], ['xxxx.', '.xxxx'], ['xx.x'], ['hhh'], ['.xx', 'hh.'], ['.b', 'll']],
  [['hh', '.x'], ['xxx'], ['.xx', 'xx.'], ['hh'], ['ll']],
  [['xx'], ['h'], ['xxx'], ['ll']],
];

/** Things left behind on the field: near drawing, far drawing. */
export const FINDS: readonly (readonly [near: Motif, far: Motif])[] = [
  [
    ['.ss.', 'ssss', 'kkkk'],
    ['ss', 'kk'],
  ],
  [['ss.', 'ksk'], ['s']],
  [
    ['w...w', '.www.', 'w...k'],
    ['w.', '.w'],
  ],
  [['ww..', '.kww'], ['ww']],
  [['.o.', 'oo.'], ['o']],
  [
    ['o..', '.oo', 'x..'],
    ['o.', '.o'],
  ],
];
