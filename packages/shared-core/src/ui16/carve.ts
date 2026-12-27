/**
 * Bones, knobs, rods and rings, shaded pixel by pixel at their real size with one lamp at the top
 * left. Frames, dividers and medallions are all cut with this, so every corner is lit the same way
 * (a mirrored drawing would have its light on the wrong side).
 */
import { BLACK, IRON, type Ink } from './colors';
import { bitmap, type Bitmap } from './surface';

interface Base {
  /** Height above the ground, so taller parts cover lower ones. */
  z?: number;
  /** Colours for this part, light to dark; the picture's own ramp when left out. */
  ramp?: readonly Ink[];
}
export type Part =
  /** Rounded lump. */
  | (Base & { kind: 'knob'; x: number; y: number; rx: number; ry: number })
  /** Straight round bar between two points (horizontal or vertical). */
  | (Base & { kind: 'rod'; x0: number; y0: number; x1: number; y1: number; r: number })
  /** Oval band. */
  | (Base & { kind: 'ring'; x: number; y: number; rx: number; ry: number; band: number });

/** Direction to the lamp: up, left and towards the viewer. */
const LAMP = [-0.52, -0.66, 0.54] as const;

interface Hit {
  z: number;
  light: number;
}

const lit = (nx: number, ny: number): number => {
  const flat = Math.min(1, Math.hypot(nx, ny));
  const nz = Math.sqrt(1 - flat * flat);
  return nx * LAMP[0] + ny * LAMP[1] + nz * LAMP[2];
};

function hit(p: Part, x: number, y: number): Hit | null {
  const base = p.z ?? 0;
  if (p.kind === 'knob') {
    const nx = (x - p.x) / p.rx;
    const ny = (y - p.y) / p.ry;
    const d = nx * nx + ny * ny;
    if (d > 1) return null;
    return { z: base + Math.sqrt(1 - d) * Math.min(p.rx, p.ry), light: lit(nx * 0.94, ny * 0.94) };
  }
  if (p.kind === 'rod') {
    const across = p.y0 === p.y1;
    const along = across ? x : y;
    const lo = across ? Math.min(p.x0, p.x1) : Math.min(p.y0, p.y1);
    const hi = across ? Math.max(p.x0, p.x1) : Math.max(p.y0, p.y1);
    if (along < lo || along > hi) return null;
    const n = ((across ? y - p.y0 : x - p.x0) as number) / p.r;
    if (Math.abs(n) > 1) return null;
    return {
      z: base + Math.sqrt(1 - n * n) * p.r,
      light: across ? lit(0, n * 0.94) : lit(n * 0.94, 0),
    };
  }
  const nx = (x - p.x) / p.rx;
  const ny = (y - p.y) / p.ry;
  const d = Math.hypot(nx, ny) || 1e-6;
  const reach = Math.min(p.rx, p.ry);
  const off = ((d - 1) * reach) / (p.band / 2);
  if (Math.abs(off) > 1) return null;
  const k = (off * 0.9) / d;
  return { z: base + Math.sqrt(1 - off * off) * (p.band / 2), light: lit(nx * k, ny * k) };
}

/** Same scratch marks every time: a small hash of the position. */
export function grain(x: number, y: number, seed = 0): number {
  let h =
    Math.imul(x + 131, 374761393) ^ Math.imul(y + 17, 668265263) ^ Math.imul(seed + 7, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface CarveOptions {
  /** Light to dark. */
  ramp?: readonly Ink[];
  outline?: Ink;
  seed?: number;
  /** Share of pixels that are nicked one step darker or polished one step lighter. */
  wear?: number;
  /** Lumps that belong together: a soft shadow between them instead of a black line. */
  soft?: boolean;
}

/** Render parts into a w by h picture. Pixel centres are at .5, so a knob at 4, 4 is symmetric. */
export function carve(w: number, h: number, parts: readonly Part[], o: CarveOptions = {}): Bitmap {
  const line = o.outline ?? BLACK;
  const wear = o.wear ?? 0.16;
  const out = bitmap(w, h);
  const owner = new Int16Array(w * h).fill(-1);
  const depth = new Float32Array(w * h);
  const light = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      parts.forEach((p, n) => {
        const at = hit(p, x + 0.5, y + 0.5);
        const i = y * w + x;
        if (at && (owner[i] === -1 || at.z > depth[i]!)) {
          owner[i] = n;
          depth[i] = at.z;
          light[i] = at.light;
        }
      });
    }
  const own = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= w || y >= h ? -1 : owner[y * w + x]!;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const me = owner[i]!;
      if (me < 0) {
        const near = own(x - 1, y) + own(x + 1, y) + own(x, y - 1) + own(x, y + 1);
        if (near > -4) out.data[i] = line;
        continue;
      }
      // ramp step from the light, plus wear; a dark crease where a taller part stands in front
      const ramp = parts[me]!.ramp ?? o.ramp ?? IRON;
      const last = ramp.length - 1;
      let step = Math.round((1 - Math.max(0, Math.min(1, light[i]! * 1.02 + 0.06))) * last);
      const g = grain(x, y, o.seed);
      if (g < wear / 2) step += 1;
      else if (g > 1 - wear / 2) step -= 1;
      const drop = Math.max(
        ...[own(x - 1, y), own(x, y - 1), own(x + 1, y), own(x, y + 1)].map((n, k) =>
          n < 0 || n === me ? 0 : depth[i + [-1, -w, 1, w][k]!]! - depth[i]!,
        ),
      );
      if (drop > 0.9 && !o.soft) out.data[i] = line;
      else if (o.soft)
        out.data[i] =
          ramp[Math.max(0, Math.min(last, step + (drop > 0.7 ? 3 : drop > 0.35 ? 1 : 0)))]!;
      else out.data[i] = ramp[drop > 0.3 ? last : Math.max(0, Math.min(last, step))]!;
    }
  return out;
}
