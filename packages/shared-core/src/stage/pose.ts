/** What a body does and what is drawn for it. Every kind of sprite sheet speaks these words. */
import type { Kit, SpriteFrame } from './sprites';

/** Ways to face, clockwise from up the screen: 0 is away from the camera, 4 is toward it. */
export type Facing = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * What a body can do. `set` is the stance of a line before the snap, `carry` runs with the ball under
 * an arm, `push` blocks, and `rise` gets up again. A sheet that has no such move shows the plain one.
 */
export type Move =
  | 'stand'
  | 'set'
  | 'run'
  | 'carry'
  | 'push'
  | 'aim'
  | 'throw'
  | 'catch'
  | 'dive'
  | 'fall'
  | 'rise'
  | 'die'
  | 'cheer';

/** What a body does right now. */
export interface Pose {
  readonly move: Move;
  readonly facing: Facing;
  /** Seconds since the move began. */
  readonly clock: number;
  /** Ground covered so far in strides; drives the run, so feet do not slide. */
  readonly strides: number;
}

export interface Drawing {
  readonly frame: SpriteFrame;
  readonly flip: boolean;
  /**
   * Where a ball in the hands belongs, in pixels from the foot point; not every sheet knows.
   * `ball` says whether a separate ball goes `'front'` (after the body), `'behind'` (before it),
   * or `'drawn'` (already painted into the frame, so draw no second ball).
   */
  readonly hold?: {
    readonly x: number;
    readonly y: number;
    readonly ball?: 'behind' | 'front' | 'drawn';
  };
}

/** All frames of one character, in every size. */
export interface SpriteBook {
  drawing(pose: Pose, size: number): Drawing;
}

/** A character with both of its kits. */
export interface Dressed {
  readonly book: SpriteBook;
  readonly home: Kit;
  readonly away: Kit;
}

/** The part of an image the stage needs; canvas image data fits. */
export interface ImagePixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}
