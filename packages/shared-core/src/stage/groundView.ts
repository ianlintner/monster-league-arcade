/**
 * The camera behind the action: a flat ground seen from behind and above, in mild perspective.
 *
 * Ground coordinates are `u` across (right is positive) and `w` ahead (up the screen is positive),
 * in the sport's own unit: yards for football, feet for hockey. Every screen line sits at one
 * distance and has one scale, exactly like the line tables of 16-bit hardware:
 *
 *   scale(line)  runs evenly from `farRatio` x near at the top line to near at the bottom line;
 *   ahead(line)  is how far beyond the bottom line that line looks; steps grow with 1 / scale².
 *
 * A view may give the depth a horizon of its own. Then the side lines stay as straight as before,
 * while far ground is pressed together so much that the far end of any stadium is in the picture.
 *
 * Pure maths: no canvas, no Phaser.
 */

export interface GroundViewSpec {
  /** Picture size in game pixels. */
  readonly width: number;
  readonly height: number;
  /** Game pixels per ground unit across the bottom line. */
  readonly nearScale: number;
  /** Depth of the ground on screen: lines per unit ahead at the bottom line, as a share of `nearScale`. */
  readonly tilt: number;
  /** Scale of the top line as a share of the bottom line. */
  readonly farRatio: number;
  /** The line on which ground without an end would end. Above it there is none. */
  readonly horizon?: number;
}

/** The ground point in the middle of the bottom line. */
export interface GroundCamera {
  readonly u: number;
  readonly w: number;
}

export interface GroundPoint {
  u: number;
  w: number;
}

/** A whole game pixel and the scale (pixels per unit) of its line. */
export interface ScreenPoint {
  x: number;
  y: number;
  scale: number;
}

export class GroundView {
  readonly width: number;
  readonly height: number;
  readonly nearScale: number;
  readonly farRatio: number;
  /** Lines per unit ahead at the bottom line. */
  readonly nearDepth: number;
  /** Pixels per unit across, for each line. */
  readonly scale: Float64Array;
  /** Units from the bottom line to each line; endless from the horizon up. */
  readonly ahead: Float64Array;
  /** The first line that shows ground. */
  readonly top: number;
  /** The line of endless distance; far above the picture in a view without a horizon. */
  private readonly horizon: number;
  /** Lines from there to the bottom line. */
  private readonly drop: number;
  /** Distance constant of the perspective: ahead = reach * (drop / lines below the horizon - 1). */
  private readonly reach: number;

  constructor(spec: GroundViewSpec) {
    this.width = spec.width;
    this.height = spec.height;
    this.nearScale = spec.nearScale;
    this.farRatio = spec.farRatio;
    this.nearDepth = spec.nearScale * spec.tilt;
    const last = this.height - 1;
    this.horizon = spec.horizon ?? (-this.farRatio / (1 - this.farRatio)) * last;
    this.drop = last - this.horizon;
    this.reach = this.drop / this.nearDepth;
    this.top = Math.max(0, Math.floor(this.horizon) + 1);
    this.scale = new Float64Array(this.height);
    this.ahead = new Float64Array(this.height);
    for (let row = 0; row < this.height; row++) {
      this.scale[row] = this.scaleAt(row);
      this.ahead[row] = this.aheadOf(row);
    }
  }

  /** Scale of a line as a share of the bottom line. Also valid just outside the picture. */
  ratioAt(row: number): number {
    return this.farRatio + ((1 - this.farRatio) * row) / (this.height - 1);
  }

  /** Pixels per unit across at a line. */
  scaleAt(row: number): number {
    return this.nearScale * this.ratioAt(row);
  }

  /** Lines per unit ahead at a line: how deep the ground looks there. */
  depthScaleAt(row: number): number {
    return this.nearDepth * (Math.max(0, row - this.horizon) / this.drop) ** 2;
  }

  /** Units from the bottom line to a line. Also valid just outside the picture. */
  aheadOf(row: number): number {
    if (row <= this.horizon) return Infinity;
    return this.reach * (this.drop / (row - this.horizon) - 1);
  }

  /** The line (not rounded) that looks `ahead` units beyond the bottom line. */
  rowOf(ahead: number): number {
    return this.horizon + (this.drop * this.reach) / Math.max(1e-6, this.reach + ahead);
  }

  /** World to screen: the game pixel that shows a ground point. May lie outside the picture. */
  project(u: number, w: number, camera: GroundCamera): ScreenPoint {
    const y = Math.round(this.rowOf(w - camera.w));
    const scale = this.scaleAt(y);
    return { x: Math.floor(this.width / 2 + (u - camera.u) * scale), y, scale };
  }

  /** Screen to world: the ground point under the middle of a game pixel. */
  unproject(x: number, y: number, camera: GroundCamera): GroundPoint {
    return {
      u: camera.u + (x + 0.5 - this.width / 2) / this.scaleAt(y),
      w: camera.w + this.aheadOf(y),
    };
  }

  /** Move a camera to the nearest whole pixel of the bottom line. */
  snap(camera: GroundCamera): GroundPoint {
    return {
      u: Math.round(camera.u * this.nearScale) / this.nearScale,
      w: Math.round(camera.w * this.nearDepth) / this.nearDepth,
    };
  }
}

/** A view by what is seen in the picture. All lines may be fractions, and lie outside of it. */
export interface Sight {
  readonly width: number;
  readonly height: number;
  /** The line where the action rests, and how many pixels a unit is across there. */
  readonly rest: number;
  readonly scale: number;
  /** The line where the two side lines of the ground would meet. */
  readonly meet: number;
  /** The line of endless distance, and how far the eye is from where the action rests. */
  readonly horizon: number;
  readonly distance: number;
}

export function viewFrom(sight: Sight): GroundView {
  const { width, height, rest, scale, meet, horizon, distance } = sight;
  const last = height - 1;
  const nearScale = (scale * (last - meet)) / (rest - meet);
  const nearDepth = (last - horizon) ** 2 / ((rest - horizon) * distance);
  const farRatio = -meet / (last - meet);
  return new GroundView({
    width,
    height,
    nearScale,
    tilt: nearDepth / nearScale,
    farRatio,
    horizon,
  });
}
