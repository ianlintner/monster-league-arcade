/**
 * The sprites the arcade has today, prepared for the stage until the new characters arrive.
 *
 * Today's sheets have 48-pixel cells, six per row, in one size, with a separate picture for the
 * away kit. The two pictures have the same shapes, so every pair (home colour, away colour) becomes
 * one colour number: one drawing, two kits. The three smaller sizes are made here.
 */
import { SIZE_STEPS, cutFrame, makeKit, shrinkFrame, type Kit, type SpriteFrame } from './sprites';

const CELL = 48;
const COLUMNS = 6;
const ROWS = 14;
/** The feet stand on this line of a cell. */
const FOOT = { x: 24, y: 44 };

/** Rows of today's sheets. Runs come in eight directions, clockwise seen from the player. */
const RUN_ROW = 1;
const RUN_FRAMES = 6;
/** The run frame with both feet down and the arms at rest. */
const CALM_FRAME = 4;
/** Row offset for each of the eight ways to face, counted clockwise from away (up the screen). */
const RUN_ORDER = [4, 3, 2, 1, 0, 7, 6, 5] as const;

/** Ways to face, clockwise from up the screen: 0 is away from the camera, 4 is toward it. */
export type Facing = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type Move = 'stand' | 'run' | 'aim' | 'throw' | 'dive' | 'fall' | 'die' | 'cheer';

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
}

/** All frames of one character, in every size. */
export interface SpriteBook {
  drawing(pose: Pose, size: number): Drawing;
}

/** The part of an image the stage needs; canvas image data fits. */
export interface ImagePixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

const THROW_ROW = 9;
const ONE_SHOTS: Partial<Record<Move, { row: number; frames: number }>> = {
  dive: { row: 10, frames: 3 },
  fall: { row: 11, frames: 4 },
  die: { row: 12, frames: 6 },
};
const FRAMES_PER_SECOND = 8;

class SheetBook implements SpriteBook {
  /** One list of cells per size step. */
  private readonly sizes: readonly (readonly SpriteFrame[])[];

  constructor(sheet: { width: number; pixels: Uint8Array }) {
    const cells: SpriteFrame[] = [];
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const size = { width: CELL, height: CELL };
        cells.push(cutFrame(sheet, column * CELL, row * CELL, size, FOOT));
      }
    }
    this.sizes = SIZE_STEPS.map((factor) => cells.map((cell) => shrinkFrame(cell, factor)));
  }

  drawing(pose: Pose, size: number): Drawing {
    const cell = (row: number, column: number, flip = false): Drawing => ({
      frame: this.sizes[size]![row * COLUMNS + column]!,
      flip,
    });
    const tick = Math.floor(pose.clock * FRAMES_PER_SECOND);
    const calm = (): Drawing => cell(RUN_ROW + RUN_ORDER[pose.facing], CALM_FRAME);
    const left = pose.facing > 4;
    switch (pose.move) {
      case 'run': {
        const frame = Math.floor((pose.strides % 1) * RUN_FRAMES);
        return cell(RUN_ROW + RUN_ORDER[pose.facing], frame);
      }
      case 'stand':
        // There is a standing drawing toward the camera only; other ways use a calm run frame.
        return pose.facing === 4 ? cell(0, tick % 4) : calm();
      case 'aim':
      case 'throw':
        // The old sheet throws sideways only; upfield the calm run frame looks better.
        if (pose.facing < 2 || pose.facing === 7) return calm();
        return cell(THROW_ROW, pose.move === 'aim' ? 1 : 3, left);
      case 'cheer':
        return cell(13, tick % 4);
      default: {
        const shot = ONE_SHOTS[pose.move]!;
        return cell(shot.row, Math.min(tick, shot.frames - 1), left);
      }
    }
  }
}

export interface StandIn {
  readonly book: SpriteBook;
  readonly home: Kit;
  readonly away: Kit;
}

/**
 * Prepare one of today's characters. `repaint` lifts colours that were made for the old, brighter
 * field to the new night palette; both are 0xRRGGBB.
 */
export function standIn(
  home: ImagePixels,
  away: ImagePixels = home,
  repaint: Readonly<Record<number, number>> = {},
): StandIn {
  const numbers = new Map<number, number>();
  const homeColours: number[] = [];
  const awayColours: number[] = [];
  const pixels = new Uint8Array(home.width * home.height);
  const colourAt = (image: ImagePixels, at: number): number =>
    (image.data[at * 4]! << 16) | (image.data[at * 4 + 1]! << 8) | image.data[at * 4 + 2]!;
  for (let at = 0; at < pixels.length; at++) {
    if (home.data[at * 4 + 3]! < 128) continue;
    const [h, a] = [colourAt(home, at), colourAt(away, at)];
    const pair = h * 0x1000000 + a;
    let number = numbers.get(pair);
    if (number === undefined) {
      number = homeColours.push(repaint[h] ?? h);
      awayColours.push(repaint[a] ?? a);
      numbers.set(pair, number);
    }
    pixels[at] = number;
  }
  return {
    book: new SheetBook({ width: home.width, pixels }),
    home: makeKit(homeColours),
    away: makeKit(awayColours),
  };
}
