/**
 * Iron and bone frames. Rails are laid in whole 8-pixel tiles between knobbly bone joints, so a
 * frame can take any size that is a multiple of a tile and is never stretched.
 */
import { BLACK, BOARD, BONE, GOLD, IRON, PIT, PLUM, ink, type Ink } from './colors';
import { carve, grain, type Part } from './carve';
import { Surface, bitmap, fromRows, type Bitmap } from './surface';

export const TILE = 8;
/** Thickness of a rail with its outlines. */
export const RAIL = 5;
/** How far the joints stand out beyond the rails. */
export const KNOB = 3;

/** `iron` with bone joints for cards and bars, plain `steel` for name plates, `gold` for the winner. */
export type Metal = 'iron' | 'steel' | 'gold';

/** Largest whole-tile size that fits. */
export const snap = (n: number): number => Math.floor(n / TILE) * TILE;
/** Smallest whole-tile size that holds `n`. */
export const snapUp = (n: number): number => Math.ceil(n / TILE) * TILE;

const RAMPS: Record<Metal, { rail: readonly Ink[]; joint: readonly Ink[] }> = {
  iron: { rail: IRON, joint: BONE },
  steel: { rail: IRON, joint: IRON },
  gold: { rail: GOLD, joint: GOLD },
};

const store = new Map<string, Bitmap>();
/** Pixels that are kept, 16 MB: a whole visit in one window, menus and match, needs a quarter. */
const STORED = 4e6;
let stored = 0;
/** Finished parts are kept, so a frame is worked out once and then only copied. */
export function cached(key: string, make: () => Bitmap): Bitmap {
  const known = store.get(key);
  if (known) return known;
  const made = make();
  // many window sizes in one visit would pile up; starting over costs one frame
  if (stored > STORED) {
    store.clear();
    stored = 0;
  }
  stored += made.w * made.h;
  store.set(key, made);
  return made;
}

/** Steps on the ramp for the three visible rows of a rail: highlight, face, underside. */
function railSteps(metal: Metal, g: number, nick: boolean): readonly [number, number, number] {
  if (metal === 'gold')
    return [g > 0.72 ? 0 : g < 0.15 ? 2 : 1, nick ? 5 : g > 0.55 ? 2 : 3, g < 0.3 ? 6 : 5];
  if (metal === 'steel')
    return [nick ? 3 : g > 0.7 ? 0 : 1, nick ? 5 : g > 0.75 ? 3 : 4, g < 0.4 ? 6 : 5];
  return [nick ? 4 : g > 0.85 ? 2 : 3, nick ? 5 : g > 0.72 ? 3 : 4, g < 0.35 ? 6 : 5];
}

/** Colour of a rail of any shape: `row` 1 to 3 from the light to the shade, `along` its length. */
export function railTone(metal: Metal, row: number, along: number): Ink {
  const r = RAMPS[metal].rail;
  const steps = railSteps(metal, grain(along >> 1, 7, 3), grain(along, 9, 3) > 0.97);
  return r[Math.min(r.length - 1, steps[row - 1]!)]!;
}

/** One tile of rail; four versions with different scratches so long rails do not look stamped. */
function railTile(metal: Metal, across: boolean, version: number): Bitmap {
  return cached(`rail/${metal}/${across}/${version}`, () => {
    const r = RAMPS[metal].rail;
    const out = bitmap(across ? TILE : RAIL, across ? RAIL : TILE);
    for (let along = 0; along < TILE; along++) {
      // scratches run along the metal, two pixels and more at a time
      const steps = railSteps(metal, grain(along >> 1, version, 3), version === 3 && along === 5);
      for (let t = 0; t < RAIL; t++) {
        const c = t === 0 || t === RAIL - 1 ? BLACK : r[Math.min(r.length - 1, steps[t - 1]!)]!;
        out.data[across ? t * TILE + along : along * RAIL + t] = c;
      }
    }
    return out;
  });
}

function rail(
  s: Surface,
  x: number,
  y: number,
  length: number,
  across: boolean,
  metal: Metal,
): void {
  for (let n = 0; n * TILE < length; n++) {
    const tile = railTile(metal, across, Math.floor(grain(n, across ? 1 : 2, 5) * 4));
    const part = {
      x: 0,
      y: 0,
      w: across ? Math.min(TILE, length - n * TILE) : RAIL,
      h: across ? RAIL : Math.min(TILE, length - n * TILE),
    };
    s.blit(tile, x + (across ? n * TILE : 0), y + (across ? 0 : n * TILE), { part });
  }
}

const JOINT = 13;

/** A corner: two bone ends of two lumps each beside the point where the rails meet. */
export function corner(metal: Metal, right: boolean, low: boolean): Bitmap {
  return cached(`corner/${metal}/${right}/${low}`, () => {
    const fx = (v: number): number => (right ? JOINT - v : v);
    const fy = (v: number): number => (low ? JOINT - v : v);
    const joint = RAMPS[metal].joint;
    const parts: Part[] = [
      { kind: 'knob', x: fx(8), y: fy(3.6), rx: 2.6, ry: 2.8, z: 1.4 },
      { kind: 'knob', x: fx(10.4), y: fy(5), rx: 2.2, ry: 2.2, z: 0.4 },
      { kind: 'knob', x: fx(3.6), y: fy(8), rx: 2.8, ry: 2.6, z: 1.4 },
      { kind: 'knob', x: fx(5.6), y: fy(10.2), rx: 2.4, ry: 2.2, z: 0.4 },
      { kind: 'knob', x: fx(7), y: fy(7.2), rx: 2.6, ry: 2.4, z: 0.5 },
    ];
    return carve(JOINT, JOINT, parts, {
      ramp: joint,
      seed: (right ? 1 : 0) + (low ? 2 : 0),
      wear: 0.08,
      soft: true,
    });
  });
}

/** Where a cross rail meets a side rail: two knuckles, one above the other. */
function tee(metal: Metal, right: boolean): Bitmap {
  return cached(`tee/${metal}/${right}`, () => {
    const fx = (v: number): number => (right ? 12 - v : v);
    return carve(
      12,
      13,
      [
        { kind: 'knob', x: fx(4), y: 7.4, rx: 3, ry: 3.6, z: 2 },
        { kind: 'knob', x: fx(7.4), y: 4.8, rx: 3.4, ry: 3.2, z: 1.6 },
      ],
      { ramp: RAMPS[metal].joint, seed: right ? 5 : 4 },
    );
  });
}

export type Fill = 'pit' | 'board' | 'none';

/** One spot of dark painted metal: nearly black, worn to violet in a few soft patches. */
function worn(x: number, y: number): Ink {
  const patch = (grain(x >> 3, y >> 2, 11) + grain((x + 4) >> 3, (y + 2) >> 2, 12)) / 2;
  const g = grain(x >> 1, y >> 1, 13);
  const v = patch * 0.75 + g * 0.25;
  return v > 0.68 ? ink('212') : v > 0.62 ? ink('112') : v < 0.28 ? PLUM : PIT;
}

/** Dark painted metal behind text, with a shadow under the top and left rails. */
export function pit(s: Surface, x: number, y: number, w: number, h: number): void {
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++)
      s.set(x + px, y + py, py === 0 || px === 0 ? BLACK : worn(x + px, y + py));
}

/** Chalk board: calm dark green with a few flecks of old chalk, dark at the edges. */
export function board(s: Surface, x: number, y: number, w: number, h: number): void {
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      const edge = Math.min(px, py, w - 1 - px, h - 1 - py);
      const g = grain(x + px, y + py, 29);
      s.set(x + px, y + py, edge === 0 ? BLACK : g > 0.994 ? BOARD[1]! : BOARD[2]!);
    }
}

export interface FrameOptions {
  metal?: Metal;
  fill?: Fill;
  /** Rows (from the frame's top) where a cross rail starts. */
  cross?: readonly number[];
  /** Leave out the shadow on what lies behind. */
  flat?: boolean;
}

/** Draw a frame. `w` and `h` must be whole tiles; joints stand out by `KNOB` pixels. */
export function drawFrame(
  s: Surface,
  x: number,
  y: number,
  w: number,
  h: number,
  o: FrameOptions = {},
): void {
  if (w % TILE || h % TILE) throw new Error(`Frame ${w}x${h} is not a whole number of tiles`);
  if (!o.flat) dropShadow(s, x, y, w, h);
  const metal = o.metal ?? 'iron';
  const key = `frame/${w}/${h}/${metal}/${o.fill ?? 'pit'}/${(o.cross ?? []).join('-')}`;
  s.blit(
    cached(key, () => frame(w, h, metal, o)),
    x - KNOB,
    y - KNOB,
  );
  if (!s.notes) return;
  // one room between every two rails, with the black line that ends the metal
  const cuts = [0, ...(o.cross ?? []), h - RAIL];
  for (let i = 1; i < cuts.length; i++) {
    const top = cuts[i - 1]! + RAIL - 1;
    s.note('room', x + RAIL - 1, y + top, w - RAIL * 2 + 2, cuts[i]! + 1 - top);
  }
}

/** Hard shadow on whatever is behind a frame. */
export function dropShadow(s: Surface, x: number, y: number, w: number, h: number): void {
  s.shade(x + 2, y + h, w, 2, 3);
  s.shade(x + w, y + 3, 2, h - 3, 3);
}

function frame(w: number, h: number, metal: Metal, o: FrameOptions): Bitmap {
  const s = new Surface(w + KNOB * 2, h + KNOB * 2);
  const [x, y] = [KNOB, KNOB];
  if (o.fill !== 'none')
    (o.fill === 'board' ? board : pit)(s, x + RAIL, y + RAIL, w - RAIL * 2, h - RAIL * 2);
  rail(s, x + RAIL, y, w - RAIL * 2, true, metal);
  rail(s, x + RAIL, y + h - RAIL, w - RAIL * 2, true, metal);
  rail(s, x, y + RAIL, h - RAIL * 2, false, metal);
  rail(s, x + w - RAIL, y + RAIL, h - RAIL * 2, false, metal);
  for (const row of o.cross ?? []) {
    rail(s, x + RAIL, y + row, w - RAIL * 2, true, metal);
    s.blit(tee(metal, false), x - KNOB, y + row - 4);
    s.blit(tee(metal, true), x + w - 12 + KNOB, y + row - 4);
  }
  for (const right of [false, true])
    for (const low of [false, true])
      s.blit(
        corner(metal, right, low),
        right ? x + w - JOINT + KNOB : x - KNOB,
        low ? y + h - JOINT + KNOB : y - KNOB,
      );
  return s;
}

/** Small raised name plate with clipped corners. Any size; `rim` is the thickness of the metal. */
export function drawPlaque(
  s: Surface,
  x: number,
  y: number,
  w: number,
  h: number,
  metal: Metal = 'iron',
  rim: 1 | 2 = 2,
): void {
  s.blit(
    cached(`plaque/${w}/${h}/${metal}/${rim}`, () => plaque(w, h, metal, rim)),
    x,
    y,
  );
  const edge = rim + 1;
  s.note('room', x + edge, y + edge, w - edge * 2, h - edge * 2);
}

function plaque(w: number, h: number, metal: Metal, rim: 1 | 2): Bitmap {
  const out = bitmap(w, h);
  const r = RAMPS[metal].rail;
  const cut = Math.min(4, Math.floor(h / 3));
  const inset = (row: number): number => Math.max(0, cut - Math.min(row, h - 1 - row));
  for (let row = 0; row < h; row++) {
    const d = inset(row);
    for (let col = d; col < w - d; col++) {
      const fromTop = Math.min(row, col - d);
      const fromEnd = Math.min(h - 1 - row, w - 1 - d - col);
      const edge = Math.min(fromTop, fromEnd);
      const g = grain(col >> 1, row, 31);
      let c: Ink;
      if (edge === 0 || edge === rim + 1) c = BLACK;
      else if (edge > rim) c = worn(col, row);
      // a round bar all the way: its upper left row is lit, the other one lies in its own shadow
      else if (rim === 1) c = r[fromTop < fromEnd ? (g > 0.75 ? 0 : 1) : g > 0.7 ? 4 : 5]!;
      else if ((edge === 1) === fromTop < fromEnd) c = r[g > 0.75 ? 0 : 1]!;
      else c = r[g > 0.6 ? 4 : 5]!;
      out.data[row * w + col] = c;
    }
  }
  return out;
}

/** A round nail head on a plate. */
export const RIVET = fromRows(['.L#.', 'L#md', 'kmdk', '.kk.'], {
  k: BLACK,
  '#': BONE[0]!,
  L: BONE[2]!,
  m: BONE[4]!,
  d: BONE[6]!,
});

/** A bone lying behind a plate; only the two knuckles at each end usually show. */
export function boneBar(w: number, h = 13): Bitmap {
  return cached(`bone/${w}/${h}`, () => {
    const m = h / 2;
    const k = h * 0.245;
    return carve(
      w,
      h,
      [
        { kind: 'rod', x0: k, y0: m, x1: w - k, y1: m, r: h * 0.2 },
        { kind: 'knob', x: k + 1, y: m - k + 0.2, rx: k + 0.6, ry: k, z: 1.4 },
        { kind: 'knob', x: k + 1, y: m + k - 0.2, rx: k + 0.6, ry: k, z: 1 },
        { kind: 'knob', x: w - k - 1, y: m - k + 0.2, rx: k + 0.6, ry: k, z: 1.4 },
        { kind: 'knob', x: w - k - 1, y: m + k - 0.2, rx: k + 0.6, ry: k, z: 1 },
      ],
      { ramp: BONE, seed: w },
    );
  });
}

/** Upright bone between two parts of a bar: iron shaft, two small knuckles at each end. */
export function boneUpright(h: number, w = 9): Bitmap {
  return cached(`upright/${w}/${h}`, () => {
    const m = w / 2;
    const joint = BONE.slice(1);
    const knob = (x: number, y: number, z: number): Part => ({
      kind: 'knob',
      x,
      y,
      rx: 2,
      ry: 2.6,
      z,
      ramp: joint,
    });
    return carve(
      w,
      h,
      [
        { kind: 'rod', x0: m, y0: 3, x1: m, y1: h - 3, r: 1.6, ramp: IRON },
        knob(m - 1.6, 3.7, 1.4),
        knob(m + 1.6, 4, 1.2),
        knob(m - 1.6, h - 4, 1.4),
        knob(m + 1.6, h - 3.7, 1.2),
      ],
      { seed: h },
    );
  });
}

/** Spear point at the end of the score bar (points left; blit with flipX for the other end). */
export const FINIAL = fromRows(
  [
    '......kk..',
    '.....kLk..',
    '.....kLdk.',
    '...kkkldk.',
    '..kLLlmdkk',
    '.kL#LlmmdL',
    'kLLlmmmddl',
    '.kdmmdddkd',
    '..kkddskkk',
    '...kkmdk..',
    '.....kmdk.',
    '.....kdk..',
    '......kk..',
  ],
  {
    k: BLACK,
    '#': BONE[0]!,
    L: BONE[1]!,
    l: BONE[2]!,
    m: BONE[4]!,
    d: BONE[5]!,
    s: BONE[6]!,
  },
);
