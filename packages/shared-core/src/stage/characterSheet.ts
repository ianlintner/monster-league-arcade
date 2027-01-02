/**
 * The new characters as `tools/characters` packs them: drawn for four distances and eight ways to
 * face, one picture per size in the colours of the home kit, with a note that lists every frame.
 */
import type { Drawing, Dressed, ImagePixels, Move, Pose, SpriteBook } from './pose';
import { SIZE_STEPS, cutFrame, makeKit, type SpriteFrame } from './sprites';

interface MoveNote {
  readonly loop: boolean;
  /** How long each frame shows, in milliseconds. */
  readonly ms: readonly number[];
  /** What happens on a frame, by its number, like `release` when the ball leaves the hand. */
  readonly events: Readonly<Record<string, string>>;
}

export interface CharacterNote {
  readonly format: number;
  readonly id: string;
  /** Colours by slot, as RRGGBB. */
  readonly colours: { readonly home: readonly string[]; readonly away: readonly string[] };
  readonly moves: Readonly<Record<string, MoveNote>>;
  /** For each size step its sheet and, for each move, nine numbers per frame, way by way. */
  readonly sizes: Readonly<
    Record<string, { sheet: string; frames: Readonly<Record<string, readonly number[]>> }>
  >;
}

/** Numbers per frame: left, top, width, height, foot, held ball from the foot, ball in front. */
const NUMBERS = 9;

/** What the stage's moves are called in the sheets. A sheet shows the first one it has. */
const NAMES: Readonly<Record<Move, readonly string[]>> = {
  stand: ['stance'],
  set: ['line', 'stance'],
  run: ['run'],
  carry: ['carry', 'run'],
  push: ['push', 'run'],
  aim: ['throw', 'stance'],
  throw: ['throw', 'stance'],
  // whoever cheers begins with a jump, both arms up
  catch: ['catch', 'celebrate'],
  dive: ['dive'],
  fall: ['fall'],
  rise: ['getup', 'stance'],
  die: ['fall'],
  cheer: ['celebrate'],
};
/** These follow the ground that is covered, so that feet do not slide. */
const STRIDES = ['run', 'carry'];

/** The frame that shows `seconds` after the start. */
function frameAt({ ms, loop }: MoveNote, seconds: number, first = 0): number {
  let left = seconds * 1000;
  if (loop) left %= ms.reduce((sum, time) => sum + time, 0);
  for (let frame = first; frame < ms.length; frame++) {
    left -= ms[frame]!;
    if (left < 0) return frame;
  }
  return ms.length - 1;
}

class CharacterBook implements SpriteBook {
  private readonly note: CharacterNote;
  private readonly sheets: readonly ImagePixels[];
  private readonly numbers: ReadonlyMap<number, number>;
  /** Frames are cut out when they are first needed. */
  private readonly cut = new Map<string, Drawing>();

  constructor(note: CharacterNote, sheets: readonly ImagePixels[]) {
    this.note = note;
    this.sheets = sheets;
    this.numbers = new Map(note.colours.home.map((rgb, i) => [parseInt(rgb, 16), i + 1]));
  }

  drawing(pose: Pose, size: number): Drawing {
    const { moves } = this.note;
    const name = NAMES[pose.move].find((one) => one in moves) ?? 'stance';
    const move = moves[name]!;
    const frame = this.frameOf(pose, move, name);
    const key = `${size} ${name} ${pose.facing} ${frame}`;
    let drawing = this.cut.get(key);
    if (!drawing) {
      drawing = this.cutOut(name, pose.facing * move.ms.length + frame, size);
      this.cut.set(key, drawing);
    }
    return drawing;
  }

  private frameOf({ move, clock, strides }: Pose, note: MoveNote, name: string): number {
    if (STRIDES.includes(name)) return Math.floor((strides % 1) * note.ms.length);
    if (name !== 'throw') return frameAt(note, clock);
    // The arm is back on the frame before the ball leaves the hand.
    const release = Object.keys(note.events).find((frame) => note.events[frame] === 'release');
    const back = Math.max(0, Number(release ?? 1) - 1);
    return move === 'aim' ? back : frameAt(note, clock, back);
  }

  private cutOut(name: string, index: number, size: number): Drawing {
    const { frames } = this.note.sizes[SIZE_STEPS[size]!]!;
    const [left, top, width, height, footX, footY, x, y, flag] = frames[name]!.slice(
      index * NUMBERS,
      (index + 1) * NUMBERS,
    ) as [number, number, number, number, number, number, number, number, number];
    const box = { width, height };
    const pixels = this.numbered(this.sheets[size]!, left, top, box);
    const frame: SpriteFrame = cutFrame({ width, pixels }, 0, 0, box, { x: footX, y: footY });
    const ball = flag === 0 ? 'behind' : flag === 2 ? 'drawn' : 'front';
    return { frame, flip: false, hold: { x, y, ball } };
  }

  /** A piece of a sheet with colour numbers instead of colours. */
  private numbered(
    { width, data }: ImagePixels,
    left: number,
    top: number,
    box: { width: number; height: number },
  ): Uint8Array {
    const pixels = new Uint8Array(box.width * box.height);
    for (let i = 0; i < pixels.length; i++) {
      const at = ((top + Math.floor(i / box.width)) * width + left + (i % box.width)) * 4;
      if (data[at + 3]! < 128) continue;
      const rgb = (data[at]! << 16) | (data[at + 1]! << 8) | data[at + 2]!;
      const number = this.numbers.get(rgb);
      if (number === undefined) {
        throw new Error(`${this.note.id}: colour ${rgb.toString(16)} is not in its home kit`);
      }
      pixels[i] = number;
    }
    return pixels;
  }
}

/** Read a character. `sheets` are its pictures in the order of `SIZE_STEPS`. */
export function readCharacter(note: CharacterNote, sheets: readonly ImagePixels[]): Dressed {
  if (note.format !== 1) throw new Error(`${note.id}: cannot read format ${note.format}`);
  const kit = (colours: readonly string[]) => makeKit(colours.map((rgb) => parseInt(rgb, 16)));
  return {
    book: new CharacterBook(note, sheets),
    home: kit(note.colours.home),
    away: kit(note.colours.away),
  };
}
