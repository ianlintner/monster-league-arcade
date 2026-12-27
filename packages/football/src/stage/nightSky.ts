/**
 * The night behind the far end of the field: violet sky, moon, clouds and dark hills. Painted once
 * into a strip that is wider than any window; it moves more slowly than the field.
 */
import {
  SoftNoise,
  randomSource,
  toPicture,
  type Backdrop,
} from '@monster-league/shared-core/stage';

const WIDTH = 1200;
const HEIGHT = 110;
/** Pixels the sky moves per yard the camera moves sideways. */
const DRIFT = 2;

const SKY = [0x000024, 0x240024, 0x240049, 0x490049, 0x49246d, 0x6d246d].map(toPicture);
const CLOUD = [0x240049, 0x49246d, 0x6d4992].map(toPicture);
const HILL = [0x240024, 0x000000].map(toPicture);
const MOON = [0x9292b6, 0xb6b6db, 0xdbdbff, 0xffffff].map(toPicture);
const STAR = [0x9292db, 0xffffff].map(toPicture);

function paintSky(): Uint32Array {
  const sky = new Uint32Array(WIDTH * HEIGHT);
  const wisps = new SoftNoise(5, 46, 7);
  const tufts = new SoftNoise(6, 13, 4);
  const ridge = new SoftNoise(7, 60, 1);
  const bumps = new SoftNoise(8, 9, 1);
  const moon = { x: WIDTH / 2 + 74, y: 34, r: 17 };
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      // Steps of the sky meet in a checkered line, the way the era blended two colours.
      const step = (y / HEIGHT) * SKY.length + ((x + y) % 2 === 0 ? 0.18 : -0.18);
      let colour = SKY[Math.max(0, Math.min(SKY.length - 1, Math.floor(step)))]!;
      const cloud = wisps.at(x, y) * 0.65 + tufts.at(x, y) * 0.35;
      const d = Math.hypot(x - moon.x, y - moon.y);
      if (d < moon.r) {
        const light = (moon.x - x + moon.y - y) / moon.r / 2.6 + tufts.at(x * 2, y * 2) * 0.8;
        colour = MOON[Math.max(0, Math.min(3, Math.floor(1.6 + light * 1.4)))]!;
      } else if (d < moon.r + 9 && (x + y) % 2 === 0) colour = CLOUD[2]!;
      if (cloud > 0.6) colour = CLOUD[cloud > 0.72 ? 2 : cloud > 0.66 ? 1 : 0]!;
      const hill = 14 + ridge.at(x, 0) * 20 + bumps.at(x, 0) * 5;
      if (HEIGHT - y < hill) colour = HILL[HEIGHT - y < hill - 5 ? 1 : 0]!;
      sky[y * WIDTH + x] = colour;
    }
  }
  const random = randomSource(99);
  for (let i = 0; i < 170; i++) {
    const at = Math.floor(random() * 60) * WIDTH + Math.floor(random() * WIDTH);
    if (sky[at] === SKY[0] || sky[at] === SKY[1] || sky[at] === SKY[2]) {
      sky[at] = STAR[random() < 0.3 ? 1 : 0]!;
    }
  }
  return sky;
}

export class NightSky {
  private strip: Uint32Array | null = null;
  /** Where the ground ends, in yards from the near back line. */
  private readonly horizon: number;

  constructor(horizon: number) {
    this.horizon = horizon;
  }

  draw({ picture, view, camera }: Backdrop): void {
    const bottom = Math.min(view.height, Math.round(view.rowOf(this.horizon - camera.w)));
    if (bottom <= 0) return;
    this.strip ??= paintSky();
    const left = Math.round((WIDTH - view.width) / 2 + camera.u * DRIFT);
    for (let y = 0; y < bottom; y++) {
      // Above the strip the sky goes on in its darkest colour.
      const row = HEIGHT - bottom + y;
      const line = y * view.width;
      if (row < 0) picture.pixels.fill(SKY[0]!, line, line + view.width);
      else {
        const from = row * WIDTH + Math.max(0, Math.min(WIDTH - view.width, left));
        picture.pixels.set(this.strip.subarray(from, from + view.width), line);
      }
    }
  }
}
