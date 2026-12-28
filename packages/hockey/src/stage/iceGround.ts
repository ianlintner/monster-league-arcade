/**
 * The ice as a ground picture: 200 by 90 feet inside round boards, flagstones around it. Drawn
 * once, by code, in five levels of detail.
 *
 * Ice reads by its streaks: lamps and fires lie in it as upright reflections, shade runs sideways,
 * short scrapes and long skate cuts with a bright lip cross both, with the most wear where the
 * play is. Lines, circles and the emblem
 * are painted on every frame (see `iceMarks.ts`).
 */
import {
  LIGHT,
  LightRow,
  SoftNoise,
  groundLevel,
  randomSource,
  scatter,
  type GroundLevel,
  type GroundPicture,
  type LightMap,
} from '@monster-league/shared-core/stage';
import { TONE } from './ice';
import { FAR_GOAL, HALF_WIDTH, LENGTH, NEAR_GOAL, insideBoards } from './rinkShape';

/** The ground that can be seen, in feet. */
export const GROUND = { u0: -66, w0: -22, across: 132, along: 252 } as const;

/** Ground pixels per foot, finest first, and how many of the skate cuts are drawn. */
const DETAIL = [
  { perU: 5.4, perW: 2.42, cuts: 1 },
  { perU: 4.95, perW: 2.05, cuts: 0.8 },
  { perU: 4.6, perW: 1.78, cuts: 0.65 },
  { perU: 4.3, perW: 1.55, cuts: 0.5 },
  { perU: 3.6, perW: 1.55, cuts: 0.4 },
] as const;

function drawLevel(level: GroundLevel, light: LightMap, seed: number): void {
  const { texels, width, height, perU, perW } = level;
  const streaks = new SoftNoise(seed, 9, 0.8);
  const sheets = new SoftNoise(seed + 1, 21, 7);
  const mirrors = new SoftNoise(seed + 2, 1.3, 13);
  const row = new Float32Array(width);
  const upright = new Float32Array(width);
  const lights = new LightRow(width);
  const step = 1 / perU;
  const u0 = GROUND.u0 + step / 2;
  for (let y = 0, at = 0; y < height; y++) {
    const w = GROUND.w0 + (y + 0.5) / perW;
    row.fill(0);
    streaks.addRow(row, w, u0, step, 0.55);
    sheets.addRow(row, w, u0, step, 0.45);
    upright.fill(0);
    mirrors.addRow(upright, w, u0, step, 1);
    lights.read(light, w, u0, step);
    for (let x = 0; x < width; x++, at++) {
      const u = u0 + x * step;
      const n = row[x]! - 0.5;
      if (!insideBoards(u, w)) {
        texels[at] = stoneTone(u, w, n) | lights.bits(x, n * 0.6);
        continue;
      }
      // Two lights meet in a checkered seam, so the steps between them stay soft.
      const seam = ((x + y) & 1) * 0.036;
      const mirrored = upright[x]! - 0.5;
      const tone = iceTone(lights.bright[x]!, n + seam, mirrored);
      // The boards throw a narrow shadow on the ice.
      const shaded = !insideBoards(u, w, -1.1 - n * 0.5);
      texels[at] = shaded ? TONE.SHADE | LIGHT.DIM : tone | lights.bits(x, mirrored * 1.9);
    }
  }
}

function iceTone(bright: number, n: number, mirrored: number): number {
  const shine = bright + mirrored * 0.75 + n * 0.3;
  if (shine > 1.12) return TONE.SHINE;
  if (shine > 0.88) return TONE.LIGHT;
  return bright + n * 0.8 < 0.53 ? TONE.SHADE : TONE.ICE;
}

/** Flagstones, four by three feet, every other row half a stone along. */
function stoneTone(u: number, w: number, n: number): number {
  const course = Math.floor(w / 3);
  const across = (u + (course % 2) * 2) / 4;
  const [du, dw] = [across - Math.floor(across), w / 3 - course];
  if (du < 0.07 || dw < 0.12) return TONE.JOINT;
  return n > 0.12 ? TONE.STONE_LIGHT : TONE.STONE;
}

/** Where skates cut the most: in front of both nets, at the centre and at the four spots. */
const BUSY = [
  { u: 0, w: NEAR_GOAL + 6, reach: 13 },
  { u: 0, w: FAR_GOAL - 6, reach: 13 },
  { u: 0, w: LENGTH / 2, reach: 16 },
  { u: -22, w: 27, reach: 14 },
  { u: 22, w: 27, reach: 14 },
  { u: -22, w: LENGTH - 27, reach: 14 },
  { u: 22, w: LENGTH - 27, reach: 14 },
];

interface Cut {
  readonly points: readonly { u: number; w: number }[];
  readonly rank: number;
  readonly deep: boolean;
}

/** Long curved cuts all over the ice, short ones where it is busy. */
function skateCuts(seed: number): Cut[] {
  const random = randomSource(seed);
  const cuts: Cut[] = [];
  const carve = (u: number, w: number, length: number, deep: boolean): void => {
    let turn = random() * Math.PI * 2;
    const bend = (random() - 0.5) * (deep ? 0.05 : 0.16);
    const points: { u: number; w: number }[] = [];
    for (let gone = 0; gone < length; gone += 0.35) {
      if (!insideBoards(u, w, -0.8)) break;
      points.push({ u, w });
      turn += bend * 0.35;
      u += Math.cos(turn) * 0.35;
      w += Math.sin(turn) * 0.35;
    }
    cuts.push({ points, rank: random(), deep });
  };
  for (let i = 0; i < 38; i++) {
    const [u, w] = [(random() * 2 - 1) * HALF_WIDTH, random() * LENGTH];
    carve(u, w, 8 + random() * 20, random() < 0.3);
  }
  for (const { u, w, reach } of BUSY) {
    for (let i = 0; i < 7; i++) {
      const [turn, far] = [random() * Math.PI * 2, Math.sqrt(random()) * reach];
      carve(u + Math.cos(turn) * far, w + Math.sin(turn) * far, 3 + random() * 9, false);
    }
  }
  return cuts;
}

function carveCuts(level: GroundLevel, cuts: readonly Cut[], share: number): void {
  const { texels, width, height, perU, perW } = level;
  const set = (at: number, tone: number): void => {
    if ((texels[at]! & 15) < TONE.JOINT) texels[at] = (texels[at]! & 0xf0) | tone;
  };
  for (const { points, rank, deep } of cuts) {
    if (rank > share) continue;
    for (const { u, w } of points) {
      const x = Math.floor((u - GROUND.u0) * perU);
      const y = Math.floor((w - GROUND.w0) * perW);
      if (x < 0 || y < 1 || x >= width || y >= height) continue;
      const at = y * width + x;
      set(at, TONE.LIP);
      if (deep) set(at - width, TONE.GROOVE);
    }
  }
}

/** Short scrapes and here and there a glint. */
function scrape(level: GroundLevel, seed: number): void {
  const { texels, width, height, perU, perW } = level;
  for (const { u, w, kind, rank } of scatter(seed, GROUND, 7.6)) {
    if (!insideBoards(u, w, -1) || rank > 0.8) continue;
    const x = Math.floor((u - GROUND.u0) * perU);
    const y = Math.floor((w - GROUND.w0) * perW);
    if (y < 1 || y >= height - 1) continue;
    const length = 3 + Math.floor(kind * 10);
    const tone = rank < 0.4 ? TONE.SHADE : TONE.LIP;
    for (let i = 0; i < length && x + i < width; i++) {
      const at = y * width + x + i;
      texels[at] = (texels[at]! & 0xf0) | tone;
    }
  }
}

/** Draw the whole rink. The same seed always gives the same ice. */
export function createIceGround(light: LightMap, seed = 666): GroundPicture {
  const cuts = skateCuts(seed + 5);
  const levels = DETAIL.map((detail) => {
    const level = groundLevel(GROUND, detail.perU, detail.perW);
    drawLevel(level, light, seed);
    scrape(level, seed + 9);
    carveCuts(level, cuts, detail.cuts);
    return level;
  });
  return { u0: GROUND.u0, w0: GROUND.w0, levels };
}
