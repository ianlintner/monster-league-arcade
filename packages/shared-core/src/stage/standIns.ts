/**
 * The sprites the arcade has today, prepared for the stage until the new characters arrive.
 *
 * Today's sheets have 48-pixel cells, six per row, in one size, with a separate picture for the
 * away kit. The two pictures have the same shapes, so every pair (home colour, away colour) becomes
 * one colour number: one drawing, two kits. The three smaller sizes are made here.
 */
import type { Drawing, Dressed, ImagePixels, Move, Pose, SpriteBook } from './pose';
import { SIZE_STEPS, cutFrame, makeKit, shrinkFrame, type SpriteFrame } from './sprites';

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
      case 'run':
      case 'carry':
      case 'push': {
        const frame = Math.floor((pose.strides % 1) * RUN_FRAMES);
        return cell(RUN_ROW + RUN_ORDER[pose.facing], frame);
      }
      case 'rise':
      case 'stand':
      case 'set':
        // There is a standing drawing toward the camera only; other ways use a calm run frame.
        return pose.facing === 4 ? cell(0, tick % 4) : calm();
      case 'aim':
      case 'throw':
        // The old sheet throws sideways only; upfield the calm run frame looks better.
        if (pose.facing < 2 || pose.facing === 7) return calm();
        return cell(THROW_ROW, pose.move === 'aim' ? 1 : 3, left);
      case 'catch':
      case 'cheer':
        return cell(13, tick % 4);
      default: {
        const shot = ONE_SHOTS[pose.move]!;
        return cell(shot.row, Math.min(tick, shot.frames - 1), left);
      }
    }
  }
}

/**
 * Prepare one of today's characters. `repaint` lifts colours that were made for the old, brighter
 * field to the new night palette; both are 0xRRGGBB.
 */
export function standIn(
  home: ImagePixels,
  away: ImagePixels = home,
  repaint: Readonly<Record<number, number>> = {},
): Dressed {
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
