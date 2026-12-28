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
  /** Units from the bottom line to each line. */
  readonly ahead: Float64Array;
  /** Distance constant of the perspective: ahead = reach * (1 / ratio - 1). */
  private readonly reach: number;

  constructor(spec: GroundViewSpec) {
    this.width = spec.width;
    this.height = spec.height;
    this.nearScale = spec.nearScale;
    this.farRatio = spec.farRatio;
    this.nearDepth = spec.nearScale * spec.tilt;
    this.reach = (this.height - 1) / ((1 - this.farRatio) * this.nearDepth);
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
    return this.nearDepth * this.ratioAt(row) ** 2;
  }

  /** Units from the bottom line to a line. Also valid just outside the picture. */
  aheadOf(row: number): number {
    return this.reach * (1 / this.ratioAt(row) - 1);
  }

  /** The line (not rounded) that looks `ahead` units beyond the bottom line. */
  rowOf(ahead: number): number {
    const ratio = this.reach / Math.max(1e-6, this.reach + ahead);
    return ((ratio - this.farRatio) / (1 - this.farRatio)) * (this.height - 1);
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
