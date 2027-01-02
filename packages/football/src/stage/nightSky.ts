/**
 * The night behind the far end of the field: a dark violet sky, the moon behind thin clouds, and
 * hills. Painted once into a strip that is wider than any window; it moves more slowly than the
 * field.
 */
import {
  DITHER,
  SoftNoise,
  randomSource,
  toPicture,
  type Backdrop,
} from '@monster-league/shared-core/stage';

const WIDTH = 1200;
const HEIGHT = 130;
/** Pixels the sky moves per yard the camera moves sideways. */
const DRIFT = 2;

/** From the top down to the hills, each over so many rows, counted from the bottom. */
const SKY = (
  [
    [78, 0x000024],
    [52, 0x240024],
    [30, 0x240049],
    [14, 0x242449],
    [0, 0x492449],
  ] as const
).map(([above, colour]) => ({ above, colour: toPicture(colour) }));
/** Thin clouds: dark ones, and the few that catch the light. */
const CLOUD = { dark: toPicture(0x240024), light: toPicture(0x49246d) };
/** Edge and body of the far hills, then of the near ones. */
const HILL = [0x240049, 0x240024, 0x240024, 0x000000].map(toPicture);
/** Shade, face, light and craters of the moon, then its glow from the edge outward. */
const MOON = [0x9292db, 0xb6b6ff, 0xdbdbff].map(toPicture);
const CRATER = toPicture(0x6d6db6);
const GLOW = [0x494992, 0x49246d].map(toPicture);
const STAR = [0x9292db, 0xffffff].map(toPicture);

/** It hangs low, because far from the goal only a strip of the sky is in view. */
const AT = { x: WIDTH / 2 + 62, y: HEIGHT - 25, r: 11.4 };
const CRATERS = [
  [-3, -4, 2.2],
  [3.4, 1.5, 2.8],
  [-4.6, 3.4, 1.6],
  [1.5, -7, 1.3],
  [0, 6.2, 1.7],
  [6.6, -3.4, 1.2],
] as const;

function moonAt(x: number, y: number): number | null {
  const [dx, dy] = [x - AT.x, y - AT.y];
  const d = Math.hypot(dx, dy);
  if (d < AT.r) {
    if (CRATERS.some(([cx, cy, r]) => Math.hypot(dx - cx, dy - cy) < r * 0.62)) return CRATER;
    if (CRATERS.some(([cx, cy, r]) => Math.hypot(dx - cx, dy - cy) < r)) return MOON[0]!;
    const light = -(dx + dy) / AT.r;
    return MOON[light > 0.45 ? 2 : light < -0.75 ? 0 : 1]!;
  }
  if (d < AT.r + 1.6) return GLOW[0]!;
  const share = 1 - (d - AT.r - 1.6) / 6;
  return share > DITHER[(y & 3) * 4 + (x & 3)]! ? GLOW[1]! : null;
}

function paintSky(): Uint32Array {
  const sky = new Uint32Array(WIDTH * HEIGHT);
  const wisps = new SoftNoise(5, 38, 5.5);
  const tufts = new SoftNoise(6, 9, 2.6);
  const curls = new SoftNoise(9, 3.2, 1.4);
  const ridge = new SoftNoise(7, 60, 1);
  const bumps = new SoftNoise(8, 9, 1);
  for (let y = 0; y < HEIGHT; y++) {
    const up = HEIGHT - y;
    for (let x = 0; x < WIDTH; x++) {
      // Two colours of the sky fade into each other over some rows of dots.
      const blur = (DITHER[(y & 3) * 4 + (x & 3)]! - 0.5) * 11;
      let colour = SKY.find(({ above }) => up + blur > above)?.colour ?? SKY.at(-1)!.colour;
      const moon = moonAt(x, y);
      if (moon !== null) colour = moon;
      const cloud = wisps.at(x, y) * 0.55 + tufts.at(x, y) * 0.3 + curls.at(x, y) * 0.15;
      // only the thickest of them pass before the moon
      if (cloud > (moon === null ? 0.665 : 0.735)) {
        colour = cloud > 0.735 && moon === null ? CLOUD.light : CLOUD.dark;
      }
      const dip = Math.exp(-(((x - AT.x) / 34) ** 2));
      const hill = (4 + ridge.at(x, 0) * 9 + bumps.at(x, 0) * 4) * (1 - dip * 0.6);
      const near = 2 + bumps.at(x, 9) * 4;
      if (up < hill) colour = HILL[up < hill - 1 ? 1 : 0]!;
      if (up < near) colour = HILL[up < near - 1 ? 3 : 2]!;
      sky[y * WIDTH + x] = colour;
    }
  }
  const random = randomSource(99);
  for (let i = 0; i < 190; i++) {
    const at = Math.floor(random() * 84) * WIDTH + Math.floor(random() * WIDTH);
    if (sky[at] === SKY[0]!.colour || sky[at] === SKY[1]!.colour) {
      sky[at] = STAR[random() < 0.3 ? 1 : 0]!;
    }
  }
  return sky;
}

/** Painted once for all matches of a visit. */
let strip: Uint32Array | undefined;

export class NightSky {
  /** Painted while the match loads, so the first look at the far end costs nothing. */
  private readonly strip = (strip ??= paintSky());
  /** Where the ground ends, in yards from the near back line. */
  private readonly horizon: number;

  constructor(horizon: number) {
    this.horizon = horizon;
  }

  draw({ picture, view, camera }: Backdrop): void {
    const bottom = Math.min(view.height, Math.round(view.rowOf(this.horizon - camera.w)));
    if (bottom <= 0) return;
    const left = Math.round((WIDTH - view.width) / 2 + camera.u * DRIFT);
    for (let y = 0; y < bottom; y++) {
      // Above the strip the sky goes on in its darkest colour.
      const row = HEIGHT - bottom + y;
      const line = y * view.width;
      if (row < 0) picture.pixels.fill(SKY[0]!.colour, line, line + view.width);
      else {
        const from = row * WIDTH + Math.max(0, Math.min(WIDTH - view.width, left));
        picture.pixels.set(this.strip.subarray(from, from + view.width), line);
      }
    }
  }
}
