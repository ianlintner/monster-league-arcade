/**
 * The football: on the grass or under an arm, upright in a raised hand, or spinning through the
 * air. It is as big as a helmet, has white stripes and a light rim, because it must be the clearest
 * thing in the picture, also in a pile of players.
 */
import {
  drawnFrame,
  makeKit,
  rimmed,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';

/** o outline, d dark leather, b leather, h lit leather, w stripes, laces and rim. */
const LETTERS = { o: 1, d: 2, b: 3, h: 4, w: 5 };
const KIT = makeKit([0x240000, 0x6d2400, 0xb64924, 0xff9249, 0xffffdb]);

const LYING = [
  [
    '....ooooo....',
    '..oohhhhboo..',
    '.ohwhhhhbwbo.',
    'ohhwhwwwhwbbo',
    'obbwbbbbbwbdo',
    '.obwbbbbbwdo.',
    '..oodddddoo..',
    '....ooooo....',
  ],
  [
    '...ooooo...',
    '.oohhhhboo.',
    'ohwhhhhbwbo',
    'obwhwwwbwbo',
    'obwbbbbbwdo',
    '.oodddddoo.',
    '...ooooo...',
  ],
  ['..ooooo..', '.ohhhhbo.', 'ohwhwwbwo', 'obwbbbbwo', '.oodddoo.', '..ooooo..'],
  ['..oooo..', '.ohhhbo.', 'ohwwwbwo', '.oddddo.', '..oooo..'],
];
const UPRIGHT = [
  [
    '...ooo...',
    '..ohhbo..',
    '.ohwwwbo.',
    '.ohhbbdo.',
    'ohhbwbbdo',
    'ohhwwwbdo',
    'ohhbwbbdo',
    'ohhwwwbdo',
    'ohhbwbbdo',
    '.ohbbbdo.',
    '.obwwwdo.',
    '..obbdo..',
    '...ooo...',
  ],
  [
    '...oo...',
    '..ohbo..',
    '.ohwwbo.',
    '.ohhbdo.',
    'ohhwbbdo',
    'ohhwwbdo',
    'ohhwbbdo',
    '.ohbbdo.',
    '.obwwdo.',
    '..obdo..',
    '...oo...',
  ],
  [
    '..ooo..',
    '.ohhbo.',
    '.owwwo.',
    'ohhwbbo',
    'ohhwwbo',
    'ohhwbdo',
    '.owwwo.',
    '.obddo.',
    '..ooo..',
  ],
  ['..oo..', '.ohbo.', '.owwo.', 'ohwbbo', 'ohwwdo', '.owwo.', '.obdo.', '..oo..'],
];
/** Nose first, away from the camera: a round end with the laces turning around it. */
const FLYING = [
  [
    [
      '...oooo...',
      '..ohwwbo..',
      '.ohhwwbbo.',
      'ohhhwwbbbo',
      'ohhbbbbbdo',
      'ohbbbbbbdo',
      '.obbbbbdo.',
      '..obbddo..',
      '...oooo...',
    ],
    [
      '...oooo...',
      '..ohhbbo..',
      '.ohhbbbbo.',
      'ohhbbwwwwo',
      'ohbbbwwwwo',
      'ohbbbbbbdo',
      '.obbbbbdo.',
      '..obbddo..',
      '...oooo...',
    ],
    [
      '...oooo...',
      '..ohhhbo..',
      '.ohhhbbbo.',
      'ohhhbbbbbo',
      'ohhbbbbbdo',
      'ohbbwwbbdo',
      '.obbwwbdo.',
      '..obwwdo..',
      '...oooo...',
    ],
    [
      '...oooo...',
      '..ohhhbo..',
      '.ohhhbbbo.',
      'owwwwbbbbo',
      'owwwwbbbdo',
      'ohbbbbbbdo',
      '.obbbbbdo.',
      '..obbddo..',
      '...oooo...',
    ],
  ],
  [
    ['..oooo..', '.ohwwbo.', 'ohhwwbbo', 'ohbwwbdo', 'obbbbbdo', '.obbddo.', '..oooo..'],
    ['..oooo..', '.ohhhbo.', 'ohhbbwwo', 'ohbbbwwo', 'obbbbbdo', '.obbddo.', '..oooo..'],
    ['..oooo..', '.ohhhbo.', 'ohhhbbbo', 'ohbbbbdo', 'obbwwbdo', '.obwwdo.', '..oooo..'],
    ['..oooo..', '.ohhhbo.', 'owwhbbbo', 'owwbbbdo', 'obbbbbdo', '.obbddo.', '..oooo..'],
  ],
  [
    ['..ooo..', '.owwbo.', 'ohwwbbo', 'ohbbbdo', '.obddo.', '..ooo..'],
    ['..ooo..', '.ohhbo.', 'ohhbwwo', 'ohbbbdo', '.obddo.', '..ooo..'],
    ['..ooo..', '.ohhbo.', 'ohhbbbo', 'ohbwwdo', '.obwwo.', '..ooo..'],
    ['..ooo..', '.ohhbo.', 'owwbbbo', 'ohbbbdo', '.obddo.', '..ooo..'],
  ],
  [
    ['.oooo.', 'ohwwbo', 'ohbbbo', 'obbddo', '.oooo.'],
    ['.oooo.', 'ohhbbo', 'ohbwwo', 'obbddo', '.oooo.'],
    ['.oooo.', 'ohhbbo', 'ohbbbo', 'obwwdo', '.oooo.'],
    ['.oooo.', 'ohhbbo', 'owwbbo', 'obbddo', '.oooo.'],
  ],
];

const draw = (art: readonly string[]): SpriteFrame => rimmed(drawnFrame(art, LETTERS), LETTERS.w);
/** For every way to see it and every size, its frames. */
const frames = {
  lying: LYING.map((art) => [draw(art)]),
  upright: UPRIGHT.map((art) => [draw(art)]),
  flying: FLYING.map((turns) => turns.map(draw)),
} as const satisfies Record<string, SpriteFrame[][]>;

export interface BallPlace {
  readonly u: number;
  readonly w: number;
  /** Height above the grass in yards. */
  readonly lift: number;
  readonly how: keyof typeof frames;
  /** Drawn large however far away it is: everybody looks after a kick. */
  readonly large?: boolean;
}

/** The size of a ball that must not get lost in front of the graveyard. */
const LARGE = 1;

/** Pixels from the lowest row of the largest ball to its middle, where a hand holds it. */
export const gripOf = (how: BallPlace['how']): number => frames[how][0]![0]!.height >> 1;

/** The ball where it is now. `time` turns it while it flies. */
export function ballAt(place: BallPlace, time: number): Upright {
  const set = frames[place.how];
  return {
    id: 'ball',
    u: place.u,
    w: place.w,
    lift: place.lift,
    kit: KIT,
    bright: true,
    onTop: true,
    shadow: 'spot',
    // In the air the shadow tells where the ball is over the field.
    spotReach: place.how === 'flying' ? 0.6 : 0.42,
    drawing: (size) => {
      const turns = set[Math.min(size, place.large ? LARGE : set.length - 1)]!;
      return { frame: turns[Math.floor(time * 16) % turns.length]!, flip: false };
    },
  };
}
