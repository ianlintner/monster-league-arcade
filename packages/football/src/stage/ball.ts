/** The football: held, lying on the grass or spinning through the air, in four drawn sizes. */
import {
  drawnFrame,
  makeKit,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';

/** o outline, d dark leather, b leather, h lit leather, w laces. */
const LETTERS = { o: 1, d: 2, b: 3, h: 4, w: 5 };
const KIT = makeKit([0x240000, 0x6d2400, 0x924924, 0xdb6d24, 0xffffdb]);

const LYING = [
  ['...oooo...', '.oobhhboo.', 'obhwwwwhbo', 'obbhbbhbbo', '.oodbbdoo.', '...oooo...'],
  ['..oooo...', '.obhhhoo.', 'obwwwwhbo', 'obbbbbdbo', '.oodddoo.', '..oooo...'],
  ['..ooo...', '.ohhhoo.', 'obwwwhbo', '.odbbdo.', '..ooo...'],
  ['.oooo..', 'ohwwhoo', 'obbbbdo', '.oooo..'],
];
/** Nose first, away from the camera: a round end with the laces turning around it. */
const SPINNING = [
  [
    ['..oooo..', '.ohwwbo.', 'ohhwwbbo', 'ohbwwbdo', 'obbbbbdo', '.obbddo.', '..oooo..'],
    ['..oooo..', '.ohhhbo.', 'ohhbbwwo', 'ohbbwwdo', 'obbbbbdo', '.obbddo.', '..oooo..'],
    ['..oooo..', '.ohhhbo.', 'ohhhbbbo', 'ohbbbbdo', 'obbwwbdo', '.obwwdo.', '..oooo..'],
    ['..oooo..', '.ohhhbo.', 'owwhbbbo', 'ohwwbbdo', 'obbbbbdo', '.obbddo.', '..oooo..'],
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
  [
    ['.ooo.', 'ohwbo', 'obbdo', '.ooo.'],
    ['.ooo.', 'ohbwo', 'obbdo', '.ooo.'],
    ['.ooo.', 'ohbbo', 'obwdo', '.ooo.'],
    ['.ooo.', 'owbbo', 'obbdo', '.ooo.'],
  ],
];

const frames = {
  lying: LYING.map((art) => [drawnFrame(art, LETTERS)]),
  spinning: SPINNING.map((turns) => turns.map((art) => drawnFrame(art, LETTERS))),
} as const satisfies Record<string, SpriteFrame[][]>;

export interface BallPlace {
  readonly u: number;
  readonly w: number;
  /** Height above the grass in yards. */
  readonly lift: number;
  readonly flying: boolean;
}

/** The ball where it is now. `time` turns it while it flies. */
export function ballAt(place: BallPlace, time: number): Upright {
  const turn = place.flying ? Math.floor(time * 16) % 4 : 0;
  const set = place.flying ? frames.spinning : frames.lying;
  return {
    id: 'ball',
    u: place.u,
    w: place.w,
    lift: place.lift,
    kit: KIT,
    bright: true,
    onTop: true,
    shadow: 'spot',
    drawing: (size) => ({ frame: set[size]![turn]!, flip: false }),
  };
}
