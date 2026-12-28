/**
 * The football field as a ground picture: grass, worn earth and the dark strip around the field,
 * 120 by 53.3 yards plus surroundings. Drawn once, by code, in four levels of detail.
 *
 * Built like hand-made pixel art: one quiet base colour, small flecks of a lighter and a darker
 * green that gather in some places, bare earth with a ragged edge, then drawn tufts with room
 * between them. Players must stand out on it, so nothing here is large and strong at once. Every
 * shape has its place in yards, so all levels agree; far levels draw fewer and smaller tufts.
 *
 * Lines and numbers are not in here. They are painted on every frame (see `fieldMarks.ts`).
 */
import {
  LightRow,
  SoftNoise,
  groundLevel,
  scatter,
  stamp,
  type GroundLevel,
  type GroundPicture,
  type LightMap,
} from '@monster-league/shared-core/stage';
import { EARTH_MOTIFS, FINDS, GRASS_MOTIFS, INK } from './turfMotifs';
import { TONE, ZONE } from './turf';

/** Field sizes in yards. `w` runs from the back of the near end zone (0) to the far one (120). */
export const FIELD = {
  length: 120,
  halfWidth: 26.65,
  endZone: 10,
  /** Hash marks, and the middle of the painted numbers, from the centre. */
  hash: 3.1,
  numbers: 16.4,
} as const;

/** The ground around the field that can be seen. */
export const GROUND = { u0: -44, w0: -12, across: 88, along: 152 } as const;

/** Ground pixels per yard, finest first. Each is shown where a screen pixel is about that big. */
const DETAIL = [
  { perU: 9, perW: 6.8, tufts: 1 },
  { perU: 8.1, perW: 5.5, tufts: 0.8 },
  { perU: 7.2, perW: 4.35, tufts: 0.55 },
  { perU: 6.2, perW: 4.3, tufts: 0.45 },
] as const;

/** Above this the grass is gone; the flecks move the border by up to half of `RAGGED`. */
const BARE = 0.72;
const RAGGED = 0.24;

const smooth = (from: number, to: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The shapes of the field, all in yards. */
class FieldShapes {
  private readonly patches: SoftNoise;
  private readonly bites: SoftNoise;
  private readonly crumbs: SoftNoise;
  private readonly greens: SoftNoise;
  private readonly blades: SoftNoise;
  private readonly grain: SoftNoise;

  constructor(seed: number) {
    this.patches = new SoftNoise(seed, 8.5, 5.6);
    this.bites = new SoftNoise(seed + 1, 2, 1.5);
    this.crumbs = new SoftNoise(seed + 2, 0.75, 0.62);
    this.greens = new SoftNoise(seed + 3, 2.6, 1.5);
    this.blades = new SoftNoise(seed + 4, 0.8, 0.55);
    this.grain = new SoftNoise(seed + 5, 0.3, 0.36);
  }

  /** How worn the ground is; players wear out the middle, the goal lines and the benches. */
  wear(row: Float32Array, w: number, u0: number, step: number): void {
    row.fill(0);
    this.patches.addRow(row, w, u0, step, 0.6);
    this.bites.addRow(row, w, u0, step, 0.27);
    this.crumbs.addRow(row, w, u0, step, 0.13);
    const goals = 1 - smooth(0, 6, Math.min(Math.abs(w - 12), Math.abs(w - 108)));
    for (let i = 0, u = u0; i < row.length; i++, u += step) {
      const middle = 1 - smooth(3, 13, Math.abs(u));
      const bench = 1 - smooth(0.4, 2.2, Math.abs(Math.abs(u) - FIELD.halfWidth - 2.6));
      row[i]! += middle * (0.075 + goals * 0.06) + bench * 0.11 - 0.02;
    }
  }

  /** Greener and darker areas in the grass. */
  growth(row: Float32Array, w: number, u0: number, step: number): void {
    row.fill(0);
    this.greens.addRow(row, w, u0, step, 0.62);
    this.blades.addRow(row, w, u0, step, 0.38);
  }

  /** Flecks two or three ground pixels wide. */
  flecks(row: Float32Array, w: number, u0: number, step: number): void {
    row.fill(0);
    this.grain.addRow(row, w, u0, step, 1);
  }
}

/** Grass or earth at a spot, from how worn and green the area is and the fleck `n` right there. */
function toneAt(wear: number, growth: number, n: number, mown: boolean): number {
  if (wear + (n - 0.5) * RAGGED > BARE) {
    return n < 0.17 ? TONE.EARTH_DARK : n > 0.9 ? TONE.EARTH_LIGHT : TONE.EARTH;
  }
  const lush = (growth - 0.5) * 1.3 + (mown ? 0.05 : -0.04);
  if (n > 0.89 - lush) return TONE.LIGHT;
  return n < 0.09 - lush * 0.7 ? TONE.DARK : TONE.GRASS;
}

function drawLevel(level: GroundLevel, shapes: FieldShapes, light: LightMap): void {
  const { texels, width, height, perU, perW } = level;
  const wear = new Float32Array(width);
  const growth = new Float32Array(width);
  const flecks = new Float32Array(width);
  const lights = new LightRow(width);
  const step = 1 / perU;
  const u0 = GROUND.u0 + step / 2;
  for (let row = 0, at = 0; row < height; row++) {
    const w = GROUND.w0 + (row + 0.5) / perW;
    shapes.wear(wear, w, u0, step);
    shapes.growth(growth, w, u0, step);
    shapes.flecks(flecks, w, u0, step);
    lights.read(light, w, u0, step);
    const onField = w > 0 && w < FIELD.length;
    // Mown in strips of five yards: every other strip leans to the light.
    const mown = Math.floor(w / 5) % 2 === 0;
    const zone = !onField || (w > 10 && w < 110) ? ZONE.NONE : w < 60 ? ZONE.NEAR : ZONE.FAR;
    for (let column = 0; column < width; column++, at++) {
      const inside = onField && Math.abs(u0 + column * step) < FIELD.halfWidth;
      const n = flecks[column]!;
      const tone = toneAt(wear[column]!, growth[column]!, n, inside && mown);
      texels[at] = tone | lights.bits(column, n - 0.5) | (inside ? zone : 0);
    }
  }
}

/** Stamp the small drawings: tufts on grass, clods on earth, now and then a bone or a leaf. */
function dress(level: GroundLevel, index: number, seed: number): void {
  const grass = GRASS_MOTIFS[index]!;
  const earth = EARTH_MOTIFS[index]!;
  const place = (u: number, w: number): [number, number] => [
    Math.floor((u - GROUND.u0) * level.perU),
    Math.floor((w - GROUND.w0) * level.perW),
  ];
  const ink = (letter: string, under: number): number => (under & 0xf0) | INK[letter]!;
  for (const item of scatter(seed + 10, GROUND, 1.9)) {
    if (item.rank > DETAIL[index]!.tufts) continue;
    const [column, row] = place(item.u, item.w);
    const under = level.texels[row * level.width + column]! & 15;
    const set = under >= TONE.EARTH_DARK ? earth : grass;
    stamp(level, set[Math.floor(item.kind * set.length)]!, column, row, ink);
  }
  for (const item of scatter(seed + 20, GROUND, 6.5)) {
    const find = FINDS[Math.floor(item.kind * FINDS.length)]!;
    if (item.rank < 0.55) stamp(level, find[index > 1 ? 1 : 0]!, ...place(item.u, item.w), ink);
  }
}

/** Draw the whole field. The same seed always gives the same field. */
export function createFieldGround(light: LightMap, seed = 1993): GroundPicture {
  const shapes = new FieldShapes(seed);
  const levels = DETAIL.map((detail, index) => {
    const level = groundLevel(GROUND, detail.perU, detail.perW);
    drawLevel(level, shapes, light);
    dress(level, index, seed);
    return level;
  });
  return { u0: GROUND.u0, w0: GROUND.w0, levels };
}
