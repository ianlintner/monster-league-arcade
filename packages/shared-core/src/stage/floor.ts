/**
 * The floor: draws the ground line by line. Each screen line looks at one distance, takes the row
 * of the ground picture at that distance and steps through it at its own scale, nearest pixel.
 *
 * `stand` answers the reverse question for feet: which screen pixel shows the ground pixel a
 * player stands on? It uses the very same steps as the drawing, so a standing player never slides
 * over the grass, whatever the camera does.
 */
import type { GroundCamera, GroundView, ScreenPoint } from './groundView';
import type { GroundLevel, GroundPicture } from './groundPicture';

/** Column steps are 16.16 fixed point: whole-number steps, the same on every machine. */
const FIXED = 65536;

export class Floor {
  readonly view: GroundView;
  readonly ground: GroundPicture;
  private readonly lineLevel: Uint8Array;
  /** Fixed-point ground pixels per screen pixel, for each line. */
  private readonly step: Int32Array;
  /** The highest line that shows a level, or -1. */
  private readonly highest: readonly number[];

  constructor(view: GroundView, ground: GroundPicture) {
    this.view = view;
    this.ground = ground;
    this.lineLevel = new Uint8Array(view.height);
    this.step = new Int32Array(view.height);
    const last = ground.levels.length - 1;
    for (let y = 0; y < view.height; y++) {
      const fine = ground.levels.findIndex(
        (l) => l.perU <= view.scale[y]! * 1.001 && l.perW <= view.depthScaleAt(y) * 1.001,
      );
      const level = fine < 0 ? last : fine;
      this.lineLevel[y] = level;
      this.step[y] = Math.round((ground.levels[level]!.perU / view.scale[y]!) * FIXED);
    }
    this.highest = ground.levels.map((_, level) => this.lineLevel.indexOf(level, view.top));
  }

  /**
   * Draw ground before it comes into view, for a camera that moves on by up to `beyond` units, the
   * nearest first. A frame that has time to spare does this for the ones that will not.
   */
  prepare(camera: GroundCamera, beyond: number, spare: () => boolean): void {
    if (!spare()) return;
    const { levels } = this.ground;
    for (let unit = 0; unit < beyond; unit++) {
      for (let i = 0; i < levels.length; i++) {
        const level = levels[i]!;
        if (!level.need || this.highest[i]! < 0) continue;
        const last = this.rowOfLine(level, this.highest[i]!, camera);
        const [from, to] = [Math.floor(unit * level.perW), Math.floor((unit + 1) * level.perW)];
        for (let row = last + from + 1; row <= Math.min(last + to, level.height - 1); row++) {
          if (row >= 0 && level.need(row) && !spare()) return;
        }
      }
    }
  }

  /** Which detail level a screen line shows. */
  levelOfLine(y: number): number {
    return this.lineLevel[y]!;
  }

  /** Draw the whole ground. `lut` turns colour numbers into picture colours; 0 is the void. */
  draw(pixels: Uint32Array, camera: GroundCamera, lut: Uint32Array): void {
    for (let y = 0; y < this.view.height; y++) {
      this.span(pixels, y, 0, this.view.width, camera, lut);
    }
  }

  /** Draw pixels `x0` up to (not including) `x1` of one line. Clips to the picture. */
  span(
    pixels: Uint32Array,
    y: number,
    x0: number,
    x1: number,
    camera: GroundCamera,
    lut: Uint32Array,
  ): void {
    const { width, height } = this.view;
    if (y < 0 || y >= height) return;
    let from = Math.max(0, x0);
    const to = Math.min(width, x1);
    if (from >= to) return;
    const line = y * width;
    const level = this.ground.levels[this.lineLevel[y]!]!;
    const row = this.rowOfLine(level, y, camera);
    if (!(row >= 0 && row < level.height)) {
      pixels.fill(lut[0]!, line + from, line + to);
      return;
    }
    level.need?.(row);
    const step = this.step[y]!;
    const start = this.columnStart(level, y, camera);
    // Columns before and after the ground picture show the void.
    const first = Math.min(to, Math.max(from, Math.ceil(-start / step)));
    const end = Math.min(to, Math.max(first, Math.ceil((level.width * FIXED - start) / step)));
    if (first > from) pixels.fill(lut[0]!, line + from, line + first);
    from = first;
    const { texels } = level;
    const base = row * level.width;
    let at = start + from * step;
    for (let o = line + from, stop = line + end; o < stop; o++) {
      pixels[o] = lut[texels[base + (at >> 16)]!]!;
      at += step;
    }
    if (end < to) pixels.fill(lut[0]!, line + end, line + to);
  }

  /**
   * The screen pixel whose ground pixel is the one at `u`, `w`: where a foot goes. Off the
   * picture it is the plain projection.
   */
  stand(u: number, w: number, camera: GroundCamera): ScreenPoint {
    const y = this.lineAt(w, camera);
    if (y < 0 || y >= this.view.height) return this.view.project(u, w, camera);
    const level = this.ground.levels[this.lineLevel[y]!]!;
    const scale = this.view.scale[y]!;
    const column = Math.floor((u - this.ground.u0) * level.perU);
    const step = this.step[y]!;
    const start = this.columnStart(level, y, camera);
    const exact = this.view.width / 2 + (u - camera.u) * scale;
    const x = nearest(Math.floor(exact), exact - 0.5, (c) => (start + c * step) >> 16 === column);
    return { x, y, scale };
  }

  /** The screen line that shows the ground at distance `w`. May lie outside the picture. */
  lineAt(w: number, camera: GroundCamera): number {
    const exact = this.view.rowOf(w - camera.w);
    return nearest(Math.round(exact), exact, (y) => {
      if (y < 0 || y >= this.view.height) return false;
      const level = this.ground.levels[this.lineLevel[y]!]!;
      return this.rowOfLine(level, y, camera) === Math.floor((w - this.ground.w0) * level.perW);
    });
  }

  private rowOfLine(level: GroundLevel, y: number, camera: GroundCamera): number {
    return Math.floor((camera.w + this.view.ahead[y]! - this.ground.w0) * level.perW);
  }

  /** Fixed-point ground column under the middle of screen column 0. */
  private columnStart(level: GroundLevel, y: number, camera: GroundCamera): number {
    const left = camera.u - (this.view.width / 2 - 0.5) / this.view.scale[y]!;
    return Math.round((left - this.ground.u0) * level.perU * FIXED);
  }
}

/** Of `guess` and its two neighbours, the one that passes `test` and lies closest to `exact`. */
function nearest(guess: number, exact: number, test: (value: number) => boolean): number {
  let best = guess;
  let bestDistance = Infinity;
  for (let value = guess - 1; value <= guess + 1; value++) {
    const distance = Math.abs(value - exact);
    if (distance < bestDistance && test(value)) {
      best = value;
      bestDistance = distance;
    }
  }
  return best;
}
