import { describe, expect, it } from 'vitest';
import { readCharacter, type CharacterNote } from './characterSheet';
import { toPicture } from './colour9';
import type { Facing, ImagePixels, Move } from './pose';
import { SIZE_STEPS } from './sprites';

const HOME = ['240024', 'FFFFFF', '492492'];
const AWAY = ['240024', 'FFFFFF', 'DB4924'];
const MOVES = {
  stance: { loop: true, ms: [100, 100], events: {} },
  run: { loop: true, ms: [70, 70, 70, 70], events: { '1': 'step' } },
  throw: { loop: false, ms: [90, 90, 90, 50, 50], events: { '3': 'release' } },
  fall: { loop: false, ms: [80, 80, 300], events: {} },
};

/**
 * A sheet where every frame is one row of pixels whose length tells which frame it is: `length`
 * counts all frames up from 1. The first pixel of a frame has colour 1, the last one colour 3.
 */
function sample(): { note: CharacterNote; sheets: ImagePixels[]; lengthOf: typeof lengthOf } {
  const places: Record<string, number[]> = {};
  let row = 0;
  for (const [name, { ms }] of Object.entries(MOVES)) {
    places[name] = [];
    for (let i = 0; i < ms.length * 8; i++, row++) {
      places[name].push(0, row, row + 2, 1, 1, 0, 5 + i, -20 - i, 1);
    }
  }
  const lengthOf = (move: keyof typeof MOVES, facing: number, frame: number): number =>
    places[move]![(facing * MOVES[move].ms.length + frame) * 9 + 2]!;
  const width = row + 2;
  const data = new Uint8ClampedArray(width * row * 4);
  for (let y = 0; y < row; y++) {
    for (let x = 0; x < y + 2; x++) {
      const rgb = parseInt(HOME[x === 0 ? 0 : x === y + 1 ? 2 : 1]!, 16);
      data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], (y * width + x) * 4);
    }
  }
  const sizes = Object.fromEntries(
    SIZE_STEPS.map((step) => [step, { sheet: `${step}.png`, frames: places }]),
  );
  const note = {
    format: 1,
    id: 'sample',
    colours: { home: HOME, away: AWAY },
    moves: MOVES,
    sizes,
  };
  return { note, sheets: SIZE_STEPS.map(() => ({ width, height: row, data })), lengthOf };
}

describe('readCharacter', () => {
  const { note, sheets, lengthOf } = sample();
  const { book, home, away } = readCharacter(note, sheets);
  const width = (move: Move, facing: Facing, clock: number, strides = 0): number =>
    book.drawing({ move, facing, clock, strides }, 0).frame.width;

  it('has a drawing of its own for each of the eight ways to face, never a mirrored one', () => {
    for (let facing = 0; facing < 8; facing++) {
      expect(width('stand', facing as Facing, 0)).toBe(lengthOf('stance', facing, 0));
      const pose = { move: 'stand', facing: facing as Facing, clock: 0, strides: 0 } as const;
      expect(book.drawing(pose, 0).flip).toBe(false);
    }
  });

  it('takes the run from the ground covered, not from the clock', () => {
    expect(width('run', 2, 99, 0)).toBe(lengthOf('run', 2, 0));
    expect(width('run', 2, 99, 0.3)).toBe(lengthOf('run', 2, 1));
    expect(width('run', 2, 99, 7.99)).toBe(lengthOf('run', 2, 3));
  });

  it('repeats loops and holds the last frame of everything else', () => {
    expect(width('stand', 0, 0.15)).toBe(lengthOf('stance', 0, 1));
    expect(width('stand', 0, 0.25)).toBe(lengthOf('stance', 0, 0));
    expect(width('fall', 4, 0.1)).toBe(lengthOf('fall', 4, 1));
    expect(width('fall', 4, 60)).toBe(lengthOf('fall', 4, 2));
  });

  it('aims with the arm back until the throw, which starts right before the ball leaves', () => {
    expect(width('aim', 0, 60)).toBe(lengthOf('throw', 0, 2));
    expect(width('throw', 0, 0)).toBe(lengthOf('throw', 0, 2));
    expect(width('throw', 0, 0.1)).toBe(lengthOf('throw', 0, 3));
    expect(width('throw', 0, 60)).toBe(lengthOf('throw', 0, 4));
  });

  it('stands for a move the sheet does not have', () => {
    expect(width('cheer', 4, 0)).toBe(lengthOf('stance', 4, 0));
    expect(width('rise', 4, 0)).toBe(lengthOf('stance', 4, 0));
  });

  it('shows a better move as soon as a sheet brings it, and the plain one until then', () => {
    expect(width('carry', 2, 99, 0.3)).toBe(lengthOf('run', 2, 1));
    expect(width('push', 0, 99, 0.3)).toBe(lengthOf('run', 0, 1));
    // the same frames under the names of the better moves
    const { stance, run, throw: pass, fall } = note.sizes['1']!.frames;
    const frames = { stance: stance!, run: run!, carry: fall!, push: pass!, getup: fall! };
    const richer: CharacterNote = {
      ...note,
      moves: {
        ...MOVES,
        carry: MOVES.fall,
        push: { ...MOVES.throw, loop: true },
        getup: MOVES.fall,
      },
      sizes: Object.fromEntries(SIZE_STEPS.map((step) => [step, { sheet: '', frames }])),
    };
    const { book: better } = readCharacter(richer, sheets);
    const shown = (move: Move, clock: number, strides = 0): number =>
      better.drawing({ move, facing: 0, clock, strides }, 0).frame.width;
    expect(shown('carry', 99, 0.4), 'feet follow the ground').toBe(lengthOf('fall', 0, 1));
    expect(shown('push', 0.1, 99), 'and a block follows the clock').toBe(lengthOf('throw', 0, 1));
    expect(shown('rise', 0)).toBe(lengthOf('fall', 0, 0));
  });

  it('knows where a ball in the hands belongs and whether it is behind, in front, or drawn', () => {
    const pose = { move: 'stand', facing: 1, clock: 0.15, strides: 0 } as const;
    expect(book.drawing(pose, 0).hold).toEqual({ x: 5 + 3, y: -20 - 3, ball: 'front' });
    const frames = {
      ...note.sizes['1']!.frames,
      stance: Array.from({ length: 16 }, (_, i) => [
        0,
        0,
        2,
        1,
        1,
        0,
        10 + i,
        -30 - i,
        i % 3,
      ]).flat(),
    };
    const flagged: CharacterNote = {
      ...note,
      sizes: Object.fromEntries(SIZE_STEPS.map((step) => [step, { sheet: '', frames }])),
    };
    const { book: read } = readCharacter(flagged, sheets);
    expect(read.drawing({ move: 'stand', facing: 0, clock: 0, strides: 0 }, 0).hold).toEqual({
      x: 10,
      y: -30,
      ball: 'behind',
    });
    expect(read.drawing({ move: 'stand', facing: 0, clock: 0.15, strides: 0 }, 0).hold).toEqual({
      x: 11,
      y: -31,
      ball: 'front',
    });
    expect(read.drawing({ move: 'stand', facing: 1, clock: 0, strides: 0 }, 0).hold).toEqual({
      x: 12,
      y: -32,
      ball: 'drawn',
    });
  });

  it('changes the kit without touching the drawing', () => {
    const { frame } = book.drawing({ move: 'stand', facing: 0, clock: 0, strides: 0 }, 0);
    expect([...frame.pixels]).toEqual([1, 3]);
    expect(home.bands[2]![3]).toBe(toPicture(0x492492));
    expect(away.bands[2]![3]).toBe(toPicture(0xdb4924));
    expect(away.bands[2]![1]).toBe(home.bands[2]![1]);
  });

  it('refuses a sheet it cannot read instead of drawing nonsense', () => {
    expect(() => readCharacter({ ...note, format: 2 }, sheets)).toThrow(/format 2/);
    const other = { ...note, colours: { home: ['240024', 'FFFFFF', '6D6D6D'], away: AWAY } };
    const strange = readCharacter(other, sheets).book;
    expect(() => strange.drawing({ move: 'stand', facing: 0, clock: 0, strides: 0 }, 0)).toThrow(
      /492492/,
    );
  });
});
