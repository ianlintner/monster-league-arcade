/**
 * The picture: one array of game pixels and the few ways to draw on it. No canvas in here, so
 * every frame can be drawn and checked in a plain test.
 */
import { GLOW_TABLE, SHADOW_TABLE, colourTable, tableIndex } from './colour9';
import type { SpriteFrame } from './sprites';

/** The white-hot middle of a ring, and the part of it that has burned down. */
const RING_CORE = colourTable((r, g, b) => [r + 4, g + 4, b + 4]);
const RING_SPENT = colourTable((r, g, b) => [r * 0.3, g * 0.45, b * 0.62]);

/** A shape that colour tables are laid through: which one each pixel gets, counted from 1. */
export interface LightShape {
  /** From the point it is laid on to its upper left corner. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly marks: Uint8Array;
}

/** The shadow of a drawing as runs of pixels: line, first and last column, from its foot point. */
const shadows = new WeakMap<
  SpriteFrame,
  { readonly plain: Int16Array; readonly flip: Int16Array }
>();

/** The body's outline laid on the ground to the right, away from the light at the top left. */
function shadowRuns({ width, pixels, footX, footY }: SpriteFrame, flip: boolean): Int16Array {
  const runs: number[] = [];
  const reach = width + Math.round(footY * 0.4) + 1;
  const depth = Math.round(footY * 0.1);
  const dark = new Uint8Array(reach * (depth + 1));
  for (let above = 0; above <= footY; above++) {
    const row = (footY - above) * width;
    const line = Math.round(above * 0.1) * reach + Math.round(above * 0.4);
    for (let column = 0; column < width; column++) {
      if (pixels[row + (flip ? width - 1 - column : column)]) dark[line + column] = 1;
    }
  }
  const left = flip ? footX + 1 - width : -footX;
  for (let y = 0; y <= depth; y++) {
    for (let x = 0; x < reach; x++) {
      if (!dark[y * reach + x]) continue;
      const from = x;
      while (x + 1 < reach && dark[y * reach + x + 1]) x++;
      runs.push(-y, left + from, left + x);
    }
  }
  return Int16Array.from(runs);
}

export class Picture {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint32Array<ArrayBuffer>;
  /** Pixels in shadow, collected first so that two shadows never add up. */
  private readonly shade: Uint8Array;
  /** The same, four at a time: most of the picture has none. */
  private readonly shades: Uint32Array;
  private shadeTop: number;
  private shadeBottom = -1;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint32Array(width * height);
    this.shade = new Uint8Array(Math.ceil((width * height) / 4) * 4);
    this.shades = new Uint32Array(this.shade.buffer);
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
    let known = shadows.get(frame);
    if (!known) {
      known = { plain: shadowRuns(frame, false), flip: shadowRuns(frame, true) };
      shadows.set(frame, known);
    }
    const runs = flip ? known.flip : known.plain;
    for (let i = 0; i < runs.length; i += 3) {
      this.markShade(y + runs[i]!, x + runs[i + 1]!, x + runs[i + 2]!);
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
      this.markShade(y + dy, x - half, x + half);
    }
  }

  /** Darken everything collected so far, once. Call before drawing bodies. */
  settleShadows(): void {
    const { shade, shades, pixels, width } = this;
    const last = ((this.shadeBottom + 1) * width - 1) >> 2;
    for (let four = (this.shadeTop * width) >> 2; four <= last; four++) {
      if (shades[four] === 0) continue;
      for (let at = four * 4; at < four * 4 + 4; at++) {
        if (shade[at] !== 0) pixels[at] = SHADOW_TABLE[tableIndex(pixels[at]!)]!;
      }
      shades[four] = 0;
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
    const spent = RING_SPENT[tableIndex(colour)]!;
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
        const [glow, hot] = share < 1 && turn > share ? [spent, spent] : [colour, core];
        this.dot(x + dx, y + dy, far > lit ? edge : far > inner && far <= bright ? hot : glow);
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

  /** Lay a shape over the picture, its point on a pixel. */
  light(shape: LightShape, x: number, y: number, tables: readonly Uint32Array[]): void {
    const { width, marks } = shape;
    const { pixels } = this;
    const [left, top] = [x + shape.left, y + shape.top];
    const [from, to] = [Math.max(0, -left), Math.min(width, this.width - left)];
    const last = Math.min(shape.height, this.height - top);
    for (let row = Math.max(0, -top); row < last; row++) {
      let at = (top + row) * this.width + left + from;
      for (let i = row * width + from; i < row * width + to; i++, at++) {
        const mark = marks[i]!;
        if (mark !== 0) pixels[at] = tables[mark - 1]![tableIndex(pixels[at]!)]!;
      }
    }
  }

  private markShade(y: number, from: number, to: number): void {
    if (y < 0 || y >= this.height || to < 0 || from >= this.width) return;
    const line = y * this.width;
    this.shade.fill(1, line + Math.max(0, from), line + Math.min(this.width - 1, to) + 1);
    if (y < this.shadeTop) this.shadeTop = y;
    if (y > this.shadeBottom) this.shadeBottom = y;
  }
}

/** Half the width of an oval on the line `dy` from its middle, or -1 outside. */
function halfOval(reachX: number, reachY: number, dy: number): number {
  if (Math.abs(dy) > reachY) return -1;
  return Math.round(reachX * Math.sqrt(1 - (dy / (reachY + 0.5)) ** 2));
}
