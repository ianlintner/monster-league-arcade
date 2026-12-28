/**
 * Paint on the ground: lines, ticks and numbers, drawn by code on top of the floor.
 *
 * Paint is the same ground pixels shown through another colour table, so it sits in the grass and
 * wears where the grass is bare. Two rules keep it calm while the camera scrolls:
 *  - nothing is thinner than one pixel;
 *  - thickness depends only on the screen line, never on the camera, so a line changes thickness
 *    once on its way down the screen instead of flickering between two sizes.
 */
import { BLOCK_HEIGHT, BLOCK_LETTERS, BLOCK_WIDTH, type LetterRun } from './blockLetters';
import type { Floor } from './floor';
import type { GroundCamera } from './groundView';

/** A paint: what every kind of ground pixel looks like under it. */
export type PaintPot = Uint32Array;

export interface LetterSize {
  /** Size of one letter in ground units; letters are a fifth of a width apart. */
  readonly width: number;
  readonly height: number;
}

/** A drawing for the ground: runs of painted cells for each row, far row first. */
export interface Stencil {
  readonly rows: readonly (readonly LetterRun[])[];
  readonly columns: number;
}

/** Make a stencil from rows of characters; `ink` are the characters to paint. */
export function stencil(drawing: readonly string[], ink: string): Stencil {
  const rows = drawing.map((row) => {
    const runs: LetterRun[] = [];
    for (let from = 0; from < row.length; from++) {
      if (!ink.includes(row[from]!)) continue;
      let to = from;
      while (to < row.length && ink.includes(row[to]!)) to++;
      runs.push({ from, to });
      from = to;
    }
    return runs;
  });
  return { rows, columns: Math.max(...drawing.map((row) => row.length)) };
}

const LETTER_GAP = 0.2;

export class GroundPainter {
  private readonly floor: Floor;
  private pixels: Uint32Array = new Uint32Array(0);
  private camera: GroundCamera = { u: 0, w: 0 };

  constructor(floor: Floor) {
    this.floor = floor;
  }

  /** Start painting into a frame. */
  begin(pixels: Uint32Array, camera: GroundCamera): void {
    this.pixels = pixels;
    this.camera = camera;
  }

  /** A line across the field at distance `w`, from `u0` to `u1`. */
  across(w: number, thickness: number, u0: number, u1: number, pot: PaintPot): void {
    const { view } = this.floor;
    const line = this.floor.lineAt(w, this.camera);
    if (line < -4 || line > view.height + 4) return;
    const lines = Math.max(1, Math.round(thickness * view.depthScaleAt(line)));
    const top = line - (lines >> 1);
    for (let y = top; y < top + lines; y++) this.strip(y, u0, u1, pot);
  }

  /** A line running away from the camera at `u`, from distance `w0` to `w1`. */
  along(u: number, thickness: number, w0: number, w1: number, pot: PaintPot): void {
    const { view } = this.floor;
    const top = Math.max(0, this.floor.lineAt(w1, this.camera));
    const bottom = Math.min(view.height - 1, this.floor.lineAt(w0, this.camera));
    for (let y = top; y <= bottom; y++) {
      const width = Math.max(1, Math.round(thickness * view.scale[y]!));
      const middle = view.width / 2 + (u - this.camera.u) * view.scale[y]!;
      const x = Math.round(middle - width / 2);
      this.floor.span(this.pixels, y, x, x + width, this.camera, pot);
    }
  }

  /** A short dash across at `u`, `w`: hash marks and yard ticks. */
  tick(u: number, w: number, length: number, thickness: number, pot: PaintPot): void {
    const { view } = this.floor;
    const line = this.floor.lineAt(w, this.camera);
    if (line < 0 || line >= view.height) return;
    const lines = Math.max(1, Math.round(thickness * view.depthScaleAt(line)));
    const width = Math.max(2, Math.round(length * view.scale[line]!));
    const x = Math.round(view.width / 2 + (u - this.camera.u) * view.scale[line]! - width / 2);
    for (let y = line - lines + 1; y <= line; y++) {
      this.floor.span(this.pixels, y, x, x + width, this.camera, pot);
    }
  }

  /** A drawing lying on the ground, the right way up from behind: centred on `u`, foot at `w`. */
  stencil(drawing: Stencil, u: number, w: number, size: LetterSize, pot: PaintPot): void {
    const { view } = this.floor;
    const base = this.floor.lineAt(w, this.camera);
    if (base < 0 || base > view.height + size.height * view.nearDepth * 1.5) return;
    // As many lines as the ground takes from its foot to its top, seen from this line.
    const lines = Math.max(1, Math.round(base - view.rowOf(view.aheadOf(base) + size.height)));
    const { rows, columns } = drawing;
    for (let i = 0; i < lines; i++) {
      const y = base - lines + 1 + i;
      if (y < 0 || y >= view.height) continue;
      const scale = view.scale[y]!;
      const cell = (size.width * scale) / columns;
      const x = Math.round(view.width / 2 + (u - size.width / 2 - this.camera.u) * scale);
      for (const run of rows[Math.floor(((i + 0.5) * rows.length) / lines)]!) {
        const from = x + Math.round(run.from * cell);
        const to = Math.max(from + 1, x + Math.round(run.to * cell));
        this.floor.span(this.pixels, y, from, to, this.camera, pot);
      }
    }
  }

  /** A circle lying on the ground. Its ring is closed on every line, however thin it gets. */
  circle(u: number, w: number, radius: number, thickness: number, pot: PaintPot): void {
    const oval = this.ovalAt(u, w, radius);
    if (!oval) return;
    const inner = Math.max(0, radius - thickness);
    for (let dy = -oval.up; dy <= oval.down; dy++) {
      const outer = halfWidth(oval, dy, 1);
      const reach = dy < 0 ? oval.up : oval.down;
      const deep = Math.max(1, Math.round(reach * (1 - inner / radius)));
      const wide = Math.max(1, Math.round(oval.across * (1 - inner / radius)));
      const y = oval.y + dy;
      const hole = Math.abs(dy) > reach - deep ? 0 : outer - Math.max(wide, step(oval, dy));
      if (hole <= 0)
        this.floor.span(this.pixels, y, oval.x - outer, oval.x + outer, this.camera, pot);
      else {
        this.floor.span(this.pixels, y, oval.x - outer, oval.x - hole, this.camera, pot);
        this.floor.span(this.pixels, y, oval.x + hole, oval.x + outer, this.camera, pot);
      }
    }
  }

  /** A filled spot, or only its half away from or toward the camera. */
  spot(u: number, w: number, radius: number, pot: PaintPot, half?: 'far' | 'near'): void {
    const oval = this.ovalAt(u, w, radius);
    if (!oval) return;
    for (let dy = half === 'near' ? 0 : -oval.up; dy <= (half === 'far' ? 0 : oval.down); dy++) {
      const reach = Math.max(1, halfWidth(oval, dy, 1));
      this.floor.span(this.pixels, oval.y + dy, oval.x - reach, oval.x + reach, this.camera, pot);
    }
  }

  /**
   * How a circle looks from here: its middle and how far it reaches up, down and sideways. All of
   * it depends only on the line of its middle, so the shape stays rigid while the camera pans.
   */
  private ovalAt(u: number, w: number, radius: number): Oval | null {
    const { view } = this.floor;
    const y = this.floor.lineAt(w, this.camera);
    const ahead = view.aheadOf(y);
    const up = Math.max(1, Math.round(y - view.rowOf(ahead + radius)));
    const down = Math.max(1, Math.round(view.rowOf(Math.max(ahead - radius, -radius * 4)) - y));
    if (y + down < 0 || y - up >= view.height) return null;
    const scale = view.scaleAt(y);
    const x = Math.round(view.width / 2 + (u - this.camera.u) * scale);
    return { x, y, up, down, across: Math.max(1, Math.round(radius * scale)) };
  }

  /** Letters lying on the ground, readable from behind: centred on `u`, standing on `w`. */
  text(text: string, u: number, w: number, size: LetterSize, pot: PaintPot): void {
    const { view } = this.floor;
    const base = this.floor.lineAt(w, this.camera);
    if (base < 0 || base > view.height + 60) return;
    const lines = Math.max(BLOCK_HEIGHT, Math.round(size.height * view.depthScaleAt(base)));
    if (base - lines >= view.height) return;
    const pitch = size.width * (1 + LETTER_GAP);
    const left = u - (text.length * pitch - size.width * LETTER_GAP) / 2;
    for (let i = 0; i < lines; i++) {
      const y = base - lines + 1 + i;
      if (y < 0 || y >= view.height) continue;
      const row = Math.floor(((i + 0.5) * BLOCK_HEIGHT) / lines);
      const scale = view.scale[y]!;
      const cell = (size.width * scale) / BLOCK_WIDTH;
      // Rounding the word once and its pieces on their own keeps the drawing rigid in a pan.
      const x = Math.round(view.width / 2 + (left - this.camera.u) * scale);
      for (let n = 0; n < text.length; n++) {
        const letterX = x + Math.round(n * pitch * scale);
        for (const run of BLOCK_LETTERS.get(text[n]!)?.[row] ?? []) {
          const from = letterX + Math.round(run.from * cell);
          const to = letterX + Math.round(run.to * cell);
          this.floor.span(this.pixels, y, from, Math.max(from + 1, to), this.camera, pot);
        }
      }
    }
  }

  private strip(y: number, u0: number, u1: number, lut: Uint32Array): void {
    const { view } = this.floor;
    if (y < 0 || y >= view.height) return;
    const scale = view.scale[y]!;
    const x0 = Math.round(view.width / 2 + (u0 - this.camera.u) * scale);
    const x1 = Math.round(view.width / 2 + (u1 - this.camera.u) * scale);
    this.floor.span(this.pixels, y, x0, x1, this.camera, lut);
  }
}

interface Oval {
  readonly x: number;
  readonly y: number;
  readonly up: number;
  readonly down: number;
  readonly across: number;
}

/** Half the width of an oval on the line `dy` below its middle. */
function halfWidth({ across, up, down }: Oval, dy: number, share: number): number {
  const reach = (dy < 0 ? up : down) + 0.5;
  return Math.round(across * share * Math.sqrt(Math.max(0, 1 - (dy / reach) ** 2)));
}

/** How far the oval's edge moves sideways to the next line out: the ring must cover that. */
function step(oval: Oval, dy: number): number {
  const next = dy < 0 ? dy - 1 : dy + 1;
  return halfWidth(oval, dy, 1) - halfWidth(oval, next, 1);
}
