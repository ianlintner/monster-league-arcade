/**
 * The picture: one array of game pixels and the few ways to draw on it. No canvas in here, so
 * every frame can be drawn and checked in a plain test.
 */
import { GLOW_TABLE, SHADOW_TABLE, colourTable, tableIndex } from './colour9';
import type { SpriteFrame } from './sprites';

/** The white-hot middle of a ring. */
const RING_CORE = colourTable((r, g, b) => [r + 4, g + 4, b + 4]);

export class Picture {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint32Array<ArrayBuffer>;
  /** Pixels in shadow, collected first so that two shadows never add up. */
  private readonly shade: Uint8Array;
  private shadeTop: number;
  private shadeBottom = -1;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint32Array(width * height);
    this.shade = new Uint8Array(width * height);
    this.shadeTop = height;
  }

  /** Draw a sprite with its foot point on a pixel. A `veiled` one shows every other pixel only. */
  sprite(
    frame: SpriteFrame,
    x: number,
    y: number,
    colours: Uint32Array,
    flip = false,
    veiled = false,
  ): void {
    const { width: w, pixels } = frame;
    const left = x - (flip ? w - 1 - frame.footX : frame.footX);
    const top = y - frame.footY;
    const from = Math.max(0, -left);
    const to = Math.min(w, this.width - left);
    const last = Math.min(frame.height, this.height - top);
    const step = flip ? -1 : 1;
    for (let row = Math.max(0, -top); row < last; row++) {
      let out = (top + row) * this.width + left + from;
      let at = row * w + (flip ? w - 1 - from : from);
      for (let column = from; column < to; column++, out++, at += step) {
        const n = pixels[at]!;
        if (n === 0 || (veiled && ((row + column) & 1) === 0)) continue;
        this.pixels[out] = colours[n]!;
      }
    }
  }

  /**
   * Collect the shadow of a standing sprite: a dark spot under the feet and the body's outline
   * laid on the ground to the right, away from the light at the top left.
   */
  castShadow(frame: SpriteFrame, x: number, y: number, flip = false): void {
    const reach = Math.max(3, Math.round(frame.width * 0.4));
    this.ovalShadow(x + 1, y, reach, Math.max(1, Math.round(reach * 0.34)));
    const { width: w, pixels } = frame;
    const left = x - (flip ? w - 1 - frame.footX : frame.footX);
    for (let row = 0; row < frame.height; row++) {
      const above = frame.footY - row;
      if (above < 0) break;
      const lineY = y - Math.round(above * 0.1);
      const shift = left + Math.round(above * 0.4);
      for (let column = 0; column < w; column++) {
        if (pixels[row * w + (flip ? w - 1 - column : column)] !== 0) {
          this.markShade(shift + column, lineY);
        }
      }
    }
  }

  /**
   * The mirror image of a standing sprite on shiny ground: every other line below the feet, down
   * to two thirds of its height, through a colour table.
   */
  mirror(frame: SpriteFrame, x: number, y: number, table: Uint32Array, flip = false): void {
    const { width: w, pixels } = frame;
    const left = x - (flip ? w - 1 - frame.footX : frame.footX);
    for (let above = 1; above < frame.footY * 0.66; above += 2) {
      const line = y + above;
      if (line < 0 || line >= this.height) continue;
      const row = (frame.footY - above) * w;
      for (let column = 0; column < w; column++) {
        const px = left + column;
        if (px < 0 || px >= this.width) continue;
        if (pixels[row + (flip ? w - 1 - column : column)] === 0) continue;
        const at = line * this.width + px;
        this.pixels[at] = table[tableIndex(this.pixels[at]!)]!;
      }
    }
  }

  /** Collect an oval shadow, for the ball, the puck and things that stand still. */
  ovalShadow(x: number, y: number, reachX: number, reachY: number): void {
    for (let dy = -reachY; dy <= reachY; dy++) {
      const half = Math.round(reachX * Math.sqrt(1 - (dy / (reachY + 0.5)) ** 2));
      for (let dx = -half; dx <= half; dx++) this.markShade(x + dx, y + dy);
    }
  }

  /** Darken everything collected so far, once. Call before drawing bodies. */
  settleShadows(): void {
    for (let y = this.shadeTop; y <= this.shadeBottom; y++) {
      const line = y * this.width;
      for (let at = line; at < line + this.width; at++) {
        if (this.shade[at] === 0) continue;
        this.shade[at] = 0;
        this.pixels[at] = SHADOW_TABLE[tableIndex(this.pixels[at]!)]!;
      }
    }
    this.shadeTop = this.height;
    this.shadeBottom = -1;
  }

  /**
   * An oval ring lying on the ground: a light core between two lines of its colour, with a dark
   * edge outside. Only `share` of it is lit, clockwise from its far side; the rest is dark.
   */
  ring(x: number, y: number, reachX: number, colour: number, edge: number, share = 1): void {
    const reachY = Math.max(3, Math.round(reachX * 0.3));
    const core = RING_CORE[tableIndex(colour)]!;
    for (let dy = -reachY - 1; dy <= reachY + 1; dy++) {
      const outer = halfOval(reachX + 1, reachY + 1, dy);
      const lit = halfOval(reachX, reachY, dy);
      const bright = halfOval(reachX - 1, reachY - 1, dy);
      const inner = halfOval(reachX - 3, reachY - 2, dy);
      const hole = halfOval(reachX - 4, reachY - 3, dy);
      for (let dx = -outer; dx <= outer; dx++) {
        const far = Math.abs(dx);
        if (far <= hole) continue;
        const turn = (Math.atan2(dx, (-dy * reachX) / reachY) / (Math.PI * 2) + 1) % 1;
        const dark = far > lit || (share < 1 && turn > share);
        this.dot(x + dx, y + dy, dark ? edge : far > inner && far <= bright ? core : colour);
      }
    }
  }

  /** A straight stroke from pixel to pixel, `thick` pixels wide, for sticks and ropes. */
  stroke(
    from: { x: number; y: number },
    to: { x: number; y: number },
    colour: number,
    thick = 1,
  ): void {
    const steps = Math.max(1, Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(from.x + ((to.x - from.x) * i) / steps);
      const y = Math.round(from.y + ((to.y - from.y) * i) / steps);
      this.box(x, y, thick, thick, colour);
    }
  }

  /** The line around a sprite, one pixel wide, without the sprite itself. */
  outline(frame: SpriteFrame, x: number, y: number, colour: number, flip = false): void {
    const { width, height, pixels } = frame;
    const solid = (column: number, row: number): boolean =>
      column >= 0 &&
      row >= 0 &&
      column < width &&
      row < height &&
      pixels[row * width + (flip ? width - 1 - column : column)] !== 0;
    const left = x - (flip ? width - 1 - frame.footX : frame.footX);
    for (let row = -1; row <= height; row++) {
      for (let column = -1; column <= width; column++) {
        if (solid(column, row)) continue;
        const beside =
          solid(column - 1, row) ||
          solid(column + 1, row) ||
          solid(column, row - 1) ||
          solid(column, row + 1);
        if (beside) this.dot(left + column, y - frame.footY + row, colour);
      }
    }
  }

  dot(x: number, y: number, colour: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.pixels[y * this.width + x] = colour;
  }

  box(x: number, y: number, width: number, height: number, colour: number): void {
    const from = Math.max(0, x);
    const to = Math.min(this.width, x + width);
    if (to <= from) return;
    for (let row = Math.max(0, y); row < Math.min(this.height, y + height); row++) {
      this.pixels.fill(colour, row * this.width + from, row * this.width + to);
    }
  }

  /** Run a box through a colour table, for example to darken the ground behind text. */
  tint(x: number, y: number, width: number, height: number, table: Uint32Array): void {
    const from = Math.max(0, x);
    const to = Math.min(this.width, x + width);
    for (let row = Math.max(0, y); row < Math.min(this.height, y + height); row++) {
      for (let at = row * this.width + from; at < row * this.width + to; at++) {
        this.pixels[at] = table[tableIndex(this.pixels[at]!)]!;
      }
    }
  }

  /**
   * Warm the ground around a fire: every pixel inside, every other one at the rim. Another colour
   * table makes another light.
   */
  glow(x: number, y: number, reachX: number, reachY: number, table = GLOW_TABLE): void {
    for (let dy = -reachY; dy <= reachY; dy++) {
      for (let dx = -reachX; dx <= reachX; dx++) {
        const d = (dx / reachX) ** 2 + (dy / reachY) ** 2;
        if (d > 1 || (d > 0.45 && ((x + dx + y + dy) & 1) === 1)) continue;
        const [px, py] = [x + dx, y + dy];
        if (px < 0 || py < 0 || px >= this.width || py >= this.height) continue;
        const at = py * this.width + px;
        this.pixels[at] = table[tableIndex(this.pixels[at]!)]!;
      }
    }
  }

  private markShade(x: number, y: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.shade[y * this.width + x] = 1;
    if (y < this.shadeTop) this.shadeTop = y;
    if (y > this.shadeBottom) this.shadeBottom = y;
  }
}

/** Half the width of an oval on the line `dy` from its middle, or -1 outside. */
function halfOval(reachX: number, reachY: number, dy: number): number {
  if (Math.abs(dy) > reachY) return -1;
  return Math.round(reachX * Math.sqrt(1 - (dy / (reachY + 0.5)) ** 2));
}
