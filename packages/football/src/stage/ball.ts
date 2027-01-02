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
import { LEATHER, spindle } from './spindle';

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
const draw = (art: readonly string[]): SpriteFrame => rimmed(drawnFrame(art, LEATHER), LEATHER.w);
/** On the grass or under an arm, and in a raised hand, for every size. */
const frames = { lying: LYING.map(draw), upright: UPRIGHT.map(draw) } as const;

export interface BallPlace {
  readonly u: number;
  readonly w: number;
  /** Height above the grass in yards. */
  readonly lift: number;
  readonly how: keyof typeof frames | 'flying';
  /** Which way it points while it flies, in radians clockwise from the right of the picture. */
  readonly turn?: number;
  /** Drawn large however far away it is: everybody looks after a kick. */
  readonly large?: boolean;
  /** Beyond the goal or behind the player who holds it, drawn in depth order. */
  readonly beyond?: boolean;
  /** Already painted into the carrier's sprite frame: track its spot, do not draw a second ball. */
  readonly drawn?: boolean;
}

/** The size of a ball that must not get lost in front of the graveyard. */
const LARGE = 1;
/** A ball in the air points up and to the right, unless somebody knows better. */
const UP = -1.1;

/** Pixels from the lowest row of the ball at `size` to its middle, where a hand holds it. */
export const gripOf = (how: keyof typeof frames, size = 0): number =>
  frames[how][Math.min(size, frames[how].length - 1)]!.height >> 1;

/** The ball where it is now. `time` turns it while it flies. */
export function ballAt(place: BallPlace, time: number): Upright {
  const { how, turn = UP, large } = place;
  const drawn = (size: number): SpriteFrame => {
    const step = Math.min(size, large ? LARGE : frames.lying.length - 1);
    // in the air it is one size larger than whoever throws it
    return how === 'flying' ? spindle(step - 1, turn, time) : frames[how][step]!;
  };
  return {
    id: 'ball',
    u: place.u,
    w: place.w,
    lift: place.lift,
    kit: KIT,
    bright: true,
    onTop: !place.beyond,
    shadow: 'spot',
    // In the air the shadow tells where the ball is over the field.
    spotReach: place.how === 'flying' ? 0.6 : 0.42,
    drawing: (size) => ({ frame: drawn(size), flip: false }),
  };
}
