/**
 * Sprites as colour numbers. A frame is a trimmed box of small numbers anchored at the feet; what
 * a number looks like comes from a kit, so home and away are the same drawing with other colours.
 */
import { toPicture } from './colour9';
import { BAND_TABLES, LIGHT_BANDS } from './lightMap';
import { tableIndex } from './colour9';

export interface SpriteFrame {
  readonly width: number;
  readonly height: number;
  /** The point between the feet, inside the box. */
  readonly footX: number;
  readonly footY: number;
  /** One colour number per pixel; 0 is clear. */
  readonly pixels: Uint8Array;
}

/** The drawn sizes for distance: full size near the action, then ever smaller sheets. */
export const SIZE_STEPS = [1, 0.88, 0.76, 0.64] as const;

/** Things that stand around are seen from further away than the players, and have more sizes. */
export const FAR_STEPS = [...SIZE_STEPS, 0.55, 0.47, 0.4, 0.34] as const;

/** What a colour number looks like, for each band of light. */
export interface Kit {
  readonly bands: readonly Uint32Array[];
}

/** Make a kit from colours as 0xRRGGBB; the first one belongs to colour number 1. */
export function makeKit(colours: readonly number[]): Kit {
  const plain = [0, ...colours.map(toPicture)];
  return {
    bands: Array.from({ length: LIGHT_BANDS }, (_, band) =>
      Uint32Array.from(plain, (c, n) => (n === 0 ? 0 : BAND_TABLES[band]![tableIndex(c)]!)),
    ),
  };
}

/** Cut a frame out of a sheet of colour numbers and drop its empty border. */
export function cutFrame(
  sheet: { width: number; pixels: Uint8Array },
  left: number,
  top: number,
  size: { width: number; height: number },
  foot: { x: number; y: number },
): SpriteFrame {
  let [x0, y0, x1, y1] = [size.width, size.height, 0, 0];
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      if (sheet.pixels[(top + y) * sheet.width + left + x] === 0) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
    }
  }
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const pixels = new Uint8Array(width * height);
  if (x1 > x0) {
    for (let y = 0; y < height; y++) {
      const from = (top + y0 + y) * sheet.width + left + x0;
      pixels.set(sheet.pixels.subarray(from, from + width), y * width);
    }
    return { width, height, footX: foot.x - x0, footY: foot.y - y0, pixels };
  }
  return { width, height, footX: 0, footY: 0, pixels };
}

/**
 * A smaller drawing of a frame, for art that exists in one size only. Each new pixel takes the
 * colour that fills most of the area it covers; the outline wins ties, so bodies stay closed.
 */
export function shrinkFrame(frame: SpriteFrame, factor: number, outline = 1): SpriteFrame {
  if (factor === 1) return frame;
  const width = Math.max(1, Math.round(frame.width * factor));
  const height = Math.max(1, Math.round(frame.height * factor));
  const pixels = new Uint8Array(width * height);
  const votes = new Float32Array(256);
  for (let y = 0; y < height; y++) {
    const top = (y * frame.height) / height;
    const bottom = ((y + 1) * frame.height) / height;
    for (let x = 0; x < width; x++) {
      const left = (x * frame.width) / width;
      const right = ((x + 1) * frame.width) / width;
      votes.fill(0);
      for (let sy = Math.floor(top); sy < bottom; sy++) {
        for (let sx = Math.floor(left); sx < right; sx++) {
          const share =
            (Math.min(right, sx + 1) - Math.max(left, sx)) *
            (Math.min(bottom, sy + 1) - Math.max(top, sy));
          const n = frame.pixels[sy * frame.width + sx]!;
          votes[n]! += n === outline ? share * 1.15 : share;
        }
      }
      let best = 0;
      for (let n = 1; n < 256; n++) if (votes[n]! > votes[best]!) best = n;
      pixels[y * width + x] = best;
    }
  }
  return {
    width,
    height,
    footX: Math.round(frame.footX * factor),
    footY: Math.round(frame.footY * factor),
    pixels,
  };
}

/** The same drawing with a line of `colour` all around it, so it stands out on anything. */
export function rimmed(frame: SpriteFrame, colour: number): SpriteFrame {
  const [width, height] = [frame.width + 2, frame.height + 2];
  const pixels = new Uint8Array(width * height);
  const own = (x: number, y: number): number =>
    x < 1 || y < 1 || x > frame.width || y > frame.height
      ? 0
      : frame.pixels[(y - 1) * frame.width + x - 1]!;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const beside = own(x - 1, y) || own(x + 1, y) || own(x, y - 1) || own(x, y + 1);
      pixels[y * width + x] = own(x, y) || (beside && colour);
    }
  }
  return { width, height, footX: frame.footX + 1, footY: frame.footY + 1, pixels };
}

/** Build a frame from a drawing in letters; the foot point is the middle of the lowest row. */
export function drawnFrame(
  rows: readonly string[],
  letters: Readonly<Record<string, number>>,
  foot?: { x: number; y: number },
): SpriteFrame {
  const width = Math.max(...rows.map((row) => row.length));
  const pixels = new Uint8Array(width * rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) pixels[y * width + x] = letters[row[x]!] ?? 0;
  });
  return {
    width,
    height: rows.length,
    footX: foot?.x ?? width >> 1,
    footY: foot?.y ?? rows.length - 1,
    pixels,
  };
}

/**
 * The size step for a body on a line `ratio` times as big as the line where the action rests.
 * Pass the step it had: it changes only when clearly past a border, so nobody flickers between
 * two sizes. A view that reaches far has more `borders` than there are drawn sizes.
 */
export function sizeStepAt(
  ratio: number,
  before = -1,
  borders: readonly number[] = STEP_BORDERS,
): number {
  const at = (step: number): number => borders[step] ?? 0;
  if (before >= 0) {
    const nearer = before === 0 ? Infinity : at(before - 1) + STEP_SLACK;
    if (ratio < nearer && ratio >= at(before) - STEP_SLACK) return before;
  }
  let step = 0;
  while (step < borders.length && ratio < at(step)) step++;
  return step;
}

/** Below each of these the next smaller sheet is used. */
const STEP_BORDERS: readonly number[] = [0.965, 0.905, 0.845];
const STEP_SLACK = 0.006;
