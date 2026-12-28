/**
 * The round badges that float over the players a button would pick, and an arrow. Their colours are
 * those of the buttons A, B and C; what is written on them is what the device in use calls them.
 */
import { SIGNS } from '../ui16/badge';
import type { Sign } from '../ui16/device';
import { toPicture } from './colour9';
import { letterRows } from './smallText';
import { drawnFrame, makeKit, type Kit, type SpriteFrame } from './sprites';

export type BadgeLetter = 'A' | 'B' | 'C';

/** The name of a button: a letter, or the sign that some pads have instead. */
export interface BadgeFace {
  readonly label: string;
  readonly sign?: Sign;
}

/** Colour numbers inside a badge. */
const EDGE = 1;
const RING = 2;
const SHINE = 3;
const FACE = 4;
const INK = 5;

const SIZE = 17;
const POINTER = 4;

/** A dark disc with a coloured ring, a name and a pointer to the player below. */
function drawBadge({ label, sign }: BadgeFace): SpriteFrame {
  const pixels = new Uint8Array(SIZE * (SIZE + POINTER));
  const middle = (SIZE - 1) / 2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const d = Math.hypot(x - middle, y - middle);
      if (d > 8.4) continue;
      const lit = x + y < SIZE - 6;
      pixels[y * SIZE + x] = d > 7.3 ? EDGE : d > 5.3 ? (lit ? SHINE : RING) : FACE;
    }
  }
  const ink = (column: number, row: number): number =>
    (pixels[(row + 5) * SIZE + column + (sign ? 5 : 6)] = INK);
  if (sign) {
    SIGNS[sign].forEach((line, row) => {
      [...line].forEach((dot, column) => dot !== '.' && ink(column, row));
    });
  } else {
    letterRows(label.charAt(0)).forEach((bits, row) => {
      for (let column = 0; column < 5; column++) if (bits & (16 >> column)) ink(column, row);
    });
  }
  for (let row = 0; row < POINTER; row++) {
    const half = POINTER - row;
    for (let dx = -half; dx <= half; dx++) {
      const rim = Math.abs(dx) === half || row === POINTER - 1;
      pixels[(SIZE - 1 + row) * SIZE + middle + dx] = rim ? EDGE : RING;
    }
  }
  return { width: SIZE, height: SIZE + POINTER, footX: middle, footY: SIZE + POINTER - 1, pixels };
}

const OUTLINE = 0x000000;
const FACE_COLOUR = 0x240024;

export const BADGES: Readonly<Record<BadgeLetter, Kit>> = {
  A: makeKit([OUTLINE, 0x49b624, 0x92ff49, FACE_COLOUR, 0x92ff49]),
  B: makeKit([OUTLINE, 0xdb2424, 0xff6d49, FACE_COLOUR, 0xff6d49]),
  C: makeKit([OUTLINE, 0x9249db, 0xdb92ff, FACE_COLOUR, 0xffdb49]),
};

const frames = new Map<string, SpriteFrame>();

/** The badge with this name on it. */
export function badgeFrame(face: BadgeFace): SpriteFrame {
  const name = face.sign ?? face.label;
  let frame = frames.get(name);
  if (!frame) frames.set(name, (frame = drawBadge(face)));
  return frame;
}

/** The same letters without any colour, for a player who is of no use right now. */
export const FAINT: Kit = makeKit([OUTLINE, 0x49496d, 0x6d6d92, FACE_COLOUR, 0xb6b6db]);

/** The bright colour of each letter, as a picture colour, for whatever else marks its player. */
export const BADGE_COLOURS: Readonly<Record<BadgeLetter, number>> = {
  A: toPicture(0x92ff49),
  B: toPicture(0xff6d49),
  C: toPicture(0xdb92ff),
};

/** Points down at the player you control when the ring under him is hidden: 1 edge, 2 ring. */
export const ARROW = drawnFrame(
  [
    '.ooooooooo.',
    'orrrrrrrrro',
    'orrrrrrrrro',
    '.orrrrrrro.',
    '..orrrrro..',
    '...orrro...',
    '....oro....',
    '.....o.....',
  ],
  { o: 1, r: 2 },
);
