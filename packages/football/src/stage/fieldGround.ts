/**
 * The football field as a ground picture: grass, worn earth and the dark strip around the field,
 * 120 by 53.3 yards plus surroundings. Drawn by code, for the view it is seen in: every distance
 * has its own drawing at the size it is shown, and a row is drawn when it first comes into view.
 *
 * Built like hand-made pixel art: one quiet base colour, small flecks of a lighter and a darker
 * green that gather in some places, bare earth with a ragged edge, then drawn tufts with room
 * between them. Players must stand out on it, so where they run the grass is calm, and what is wild
 * grows at the edges. Every shape has its place in yards, so all distances agree.
 *
 * Lines and numbers are not in here. They are painted on every frame (see `fieldMarks.ts`).
 */
import {
  LightRow,
  SoftNoise,
  groundLevel,
  levelsOf,
  scatter,
  type GroundLevel,
  type GroundPicture,
  type GroundView,
  type LightMap,
  type Motif,
  type Scattered,
} from '@monster-league/shared-core/stage';
import { CALM, EARTH_MOTIFS, FINDS, GRASS_MOTIFS, INK } from './turfMotifs';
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

/**
 * The ground around the field that can be seen. It reaches far behind the near end zone, because an
 * upright phone backs off that far when the cards cover its lower half.
 */
export const GROUND = { u0: -48, w0: -48, across: 96, along: 188 } as const;

/** Above this the grass is gone; the flecks move the border by up to half of `RAGGED`. */
const BARE = 0.72;
const RAGGED = 0.24;

const smooth = (from: number, to: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** How calm the grass is at `u`: 1 where the plays are run, 0 at the side lines and beyond. */
const calmAt = (u: number): number => 1 - smooth(17, 25, Math.abs(u));

/** The shapes of the field, all in yards. */
class FieldShapes {
  private readonly patches: SoftNoise;
  private readonly bites: SoftNoise;
  private readonly crumbs: SoftNoise;
  private readonly greens: SoftNoise;
  private readonly blades: SoftNoise;
  private readonly grain: SoftNoise;
  private readonly tips: SoftNoise;

  constructor(seed: number) {
    this.patches = new SoftNoise(seed, 8.5, 5.6);
    this.bites = new SoftNoise(seed + 1, 2, 1.5);
    this.crumbs = new SoftNoise(seed + 2, 0.75, 0.62);
    this.greens = new SoftNoise(seed + 3, 2.6, 1.5);
    this.blades = new SoftNoise(seed + 4, 0.8, 0.55);
    this.grain = new SoftNoise(seed + 5, 0.3, 0.36);
    this.tips = new SoftNoise(seed + 6, 0.115, 0.14);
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

  /** Flecks one or two ground pixels wide, which gather a little. */
  flecks(row: Float32Array, w: number, u0: number, step: number): void {
    row.fill(0);
    this.grain.addRow(row, w, u0, step, 0.34);
    this.tips.addRow(row, w, u0, step, 0.66);
  }
}

/** Grass or earth at a spot, from how worn and green the area is and the fleck `n` right there. */
function toneAt(wear: number, growth: number, n: number, mown: boolean, calm: number): number {
  if (wear + (n - 0.5) * RAGGED > BARE) {
    return n < 0.24 ? TONE.EARTH_DARK : n > 0.82 ? TONE.EARTH_LIGHT : TONE.EARTH;
  }
  const lush = (growth - 0.5) * 0.45 + (mown ? 0.025 : -0.025);
  if (n > 0.63 + calm * CALM.flecks - lush) return TONE.LIGHT;
  return n < 0.25 - calm * CALM.flecks - lush * 0.7 ? TONE.DARK : TONE.GRASS;
}

/** Rows of small drawings are this tall at most. */
const TALLEST = 5;

/** Small drawings all over the field, in strips that lie one behind the other. */
class Litter {
  private readonly strips: readonly (readonly (Scattered & { readonly bare: boolean })[])[];
  private readonly spacing: number;

  constructor(shapes: FieldShapes, seed: number, spacing: number) {
    this.spacing = spacing;
    const wear = new Float32Array(1);
    const items = scatter(seed, GROUND, spacing).map((item) => {
      shapes.wear(wear, item.w, item.u, 1);
      return { ...item, bare: wear[0]! > BARE };
    });
    const across = Math.ceil(GROUND.across / spacing);
    this.strips = Array.from({ length: Math.ceil(items.length / across) }, (_, i) =>
      items.slice(i * across, (i + 1) * across),
    );
  }

  /** Those that may reach the row of ground pixels between two distances. */
  *between(from: number, to: number): Generator<Scattered & { readonly bare: boolean }> {
    const first = Math.max(0, Math.floor((from - GROUND.w0) / this.spacing));
    const last = Math.min(this.strips.length - 1, Math.floor((to - GROUND.w0) / this.spacing));
    for (let i = first; i <= last; i++) yield* this.strips[i]!;
  }
}

/** What all levels have in common. */
interface Field {
  readonly shapes: FieldShapes;
  readonly light: LightMap;
  readonly tufts: Litter;
  readonly finds: Litter;
}

/** Draws one level, one row at a time. */
class Turf {
  private readonly field: Field;
  private readonly level: GroundLevel;
  private readonly wear: Float32Array;
  private readonly growth: Float32Array;
  private readonly flecks: Float32Array;
  private readonly lights: LightRow;
  /** How much of the flecks is left where a ground pixel is as deep as many of them. */
  private readonly crisp: number;
  /** Which set of drawings fits, and how many of them there is room for. */
  private readonly set: number;
  private readonly share: number;

  constructor(level: GroundLevel, field: Field) {
    this.level = level;
    this.field = field;
    this.wear = new Float32Array(level.width);
    this.growth = new Float32Array(level.width);
    this.flecks = new Float32Array(level.width);
    this.lights = new LightRow(level.width);
    const { perU, perW } = level;
    this.crisp = Math.max(0.3, Math.min(1, perW / 3.4));
    this.set = perU >= 8.6 ? 0 : perU >= 7.6 ? 1 : perU >= 6.4 ? 2 : 3;
    this.share = perW < 1 ? 0 : [1, 0.8, 0.55, 0.4][this.set]!;
  }

  draw(row: number): void {
    const { level, field, wear, growth, flecks, lights, crisp } = this;
    const { texels, width, perU, perW } = level;
    const step = 1 / perU;
    const u0 = GROUND.u0 + step / 2;
    const w = GROUND.w0 + (row + 0.5) / perW;
    field.shapes.wear(wear, w, u0, step);
    field.shapes.growth(growth, w, u0, step);
    field.shapes.flecks(flecks, w, u0, step);
    lights.read(field.light, w, u0, step);
    const onField = w > 0 && w < FIELD.length;
    // Mown in strips of five yards: every other strip leans to the light.
    const mown = Math.floor(w / 5) % 2 === 0;
    const zone = !onField || (w > 10 && w < 110) ? ZONE.NONE : w < 60 ? ZONE.NEAR : ZONE.FAR;
    let at = row * width;
    for (let column = 0, u = u0; column < width; column++, at++, u += step) {
      const inside = onField && Math.abs(u) < FIELD.halfWidth;
      const n = 0.5 + (flecks[column]! - 0.5) * crisp;
      const tone = toneAt(wear[column]!, growth[column]!, n, inside && mown, calmAt(u));
      texels[at] = tone | lights.bits(column, n - 0.5) | (inside ? zone : 0);
    }
    if (this.share > 0) this.dress(row);
  }

  /** Tufts on grass, clods on earth, now and then a bone or a leaf: what of them is in this row. */
  private dress(row: number): void {
    const { field, level, set, share } = this;
    const [grass, earth] = [GRASS_MOTIFS[set]!, EARTH_MOTIFS[set]!];
    const to = GROUND.w0 + (row + 1) / level.perW;
    const from = to - (TALLEST + 1) / level.perW;
    for (const item of field.tufts.between(from, to)) {
      if (item.rank > share) continue;
      const motifs = item.bare ? earth : grass;
      this.stamp(motifs[Math.floor(item.kind * motifs.length)]!, item, row);
    }
    for (const item of field.finds.between(from, to)) {
      const find = FINDS[Math.floor(item.kind * FINDS.length)]!;
      if (item.rank < 0.55) this.stamp(find[set > 1 ? 1 : 0]!, item, row);
    }
  }

  private stamp(motif: Motif, { u, w }: Scattered, row: number): void {
    const { texels, width, perU, perW } = this.level;
    const line = motif[motif.length - 1 - (row - Math.floor((w - GROUND.w0) * perW))];
    if (!line) return;
    const left = Math.floor((u - GROUND.u0) * perU);
    const ink: Readonly<Record<string, number>> = calmAt(u) > 0.5 ? CALM.ink : INK;
    for (let i = 0; i < line.length; i++) {
      const x = left + i;
      if (line[i] === '.' || x < 0 || x >= width) continue;
      const at = row * width + x;
      texels[at] = (texels[at]! & 0xf0) | ink[line[i]!]!;
    }
  }
}

/** The field for a view. The same seed always gives the same field. */
export function createFieldGround(light: LightMap, view: GroundView, seed = 1993): GroundPicture {
  const shapes = new FieldShapes(seed);
  const field: Field = {
    shapes,
    light,
    tufts: new Litter(shapes, seed + 10, 1.9),
    finds: new Litter(shapes, seed + 20, 6.5),
  };
  const levels = levelsOf(view, GROUND.along).map(({ perU, perW }): GroundLevel => {
    const level = groundLevel(GROUND, perU, perW);
    const drawn = new Uint8Array(level.height);
    let turf: Turf | undefined;
    const need = (row: number): boolean => {
      if (drawn[row]) return false;
      drawn[row] = 1;
      (turf ??= new Turf(level, field)).draw(row);
      return true;
    };
    return { ...level, need };
  });
  return { u0: GROUND.u0, w0: GROUND.w0, levels };
}
