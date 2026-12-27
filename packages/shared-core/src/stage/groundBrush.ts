/**
 * Tools for drawing ground: repeatable random numbers, soft shapes and small stamped drawings.
 *
 * Everything is seeded and placed in ground units, so a stadium looks the same on every machine and
 * the same patch of dirt lies in the same spot in every level of detail.
 */
import type { GroundLevel } from './groundPicture';

/** A small, fast random source: 0 (included) to 1 (not included). */
export function randomSource(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

/** A random number that depends only on a grid cell. */
function cellValue(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

const ease = (t: number): number => t * t * (3 - 2 * t);

/** Soft blobs about `sizeU` by `sizeW` ground units big, with values from 0 to 1. */
export class SoftNoise {
  private readonly seed: number;
  private readonly sizeU: number;
  private readonly sizeW: number;

  constructor(seed: number, sizeU: number, sizeW: number) {
    this.seed = seed;
    this.sizeU = sizeU;
    this.sizeW = sizeW;
  }

  at(u: number, w: number): number {
    const row = new Float32Array(1);
    this.addRow(row, w, u, 1, 1);
    return row[0]!;
  }

  /** Add `weight` times the noise to a row of samples at `u0`, `u0 + step`, ... */
  addRow(row: Float32Array, w: number, u0: number, step: number, weight: number): void {
    const y = w / this.sizeW;
    const y0 = Math.floor(y);
    const down = ease(y - y0);
    const value = (x: number): number => {
      const near = cellValue(x, y0, this.seed);
      return (near + (cellValue(x, y0 + 1, this.seed) - near) * down) * weight;
    };
    let x = u0 / this.sizeU;
    const stepX = step / this.sizeU;
    let cell = Math.floor(x);
    let from = value(cell);
    let rise = value(cell + 1) - from;
    for (let i = 0; i < row.length; i++, x += stepX) {
      const now = Math.floor(x);
      if (now !== cell) {
        from = now === cell + 1 ? from + rise : value(now);
        cell = now;
        rise = value(cell + 1) - from;
      }
      row[i]! += from + rise * ease(x - cell);
    }
  }
}

/** Something small that lies on the ground: a tuft, a clod, a bone. */
export interface Scattered {
  readonly u: number;
  readonly w: number;
  /** Which drawing, 0 to 1. */
  readonly kind: number;
  /** 0 to 1. Levels with less detail show only the lower ranks. */
  readonly rank: number;
}

/** Spread items over an area, about one per `spacing` squared, without clumps or holes. */
export function scatter(
  seed: number,
  area: { u0: number; w0: number; across: number; along: number },
  spacing: number,
): Scattered[] {
  const random = randomSource(seed);
  const items: Scattered[] = [];
  for (let w = 0; w < area.along; w += spacing) {
    for (let u = 0; u < area.across; u += spacing) {
      items.push({
        u: area.u0 + u + random() * spacing,
        w: area.w0 + w + random() * spacing,
        kind: random(),
        rank: random(),
      });
    }
  }
  return items;
}

/** A small drawing: one letter per ground pixel, far row first, `.` for nothing. */
export type Motif = readonly string[];

/**
 * Stamp a drawing on a level, its near left corner at a column and row. `ink` turns a letter and
 * the ground pixel under it into the new ground pixel.
 */
export function stamp(
  level: GroundLevel,
  motif: Motif,
  column: number,
  row: number,
  ink: (letter: string, under: number) => number,
): void {
  motif.forEach((line, i) => {
    const y = row + motif.length - 1 - i;
    if (y < 0 || y >= level.height) return;
    for (let c = 0; c < line.length; c++) {
      const x = column + c;
      if (line[c] === '.' || x < 0 || x >= level.width) continue;
      const at = y * level.width + x;
      level.texels[at] = ink(line[c]!, level.texels[at]!);
    }
  });
}
