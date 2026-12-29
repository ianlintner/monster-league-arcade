/**
 * A picture made of whole pixels. Everything in the interface is drawn into one of these at real
 * size, then shown at a whole-number zoom, so nothing can land between two pixels.
 */
import { shift, tinted, type Ink } from './colors';

export interface Bitmap {
  readonly w: number;
  readonly h: number;
  /** Row by row, packed colours, 0 = clear. */
  readonly data: Uint32Array;
  /** What was put on it, when that was asked for. */
  readonly notes?: Note[] | null;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What was put on a picture, in the order it was drawn: a line of text (its capitals), the room for
 * text inside a frame, a plate or a button, or a picture that text has to keep clear of.
 */
export interface Note extends Rect {
  kind: 'text' | 'room' | 'picture';
  text: string;
}

export interface BlitOptions {
  flipX?: boolean;
  flipY?: boolean;
  /** Paint every solid pixel in this one colour (silhouettes, shadows, flashes). */
  flat?: Ink;
  /** Only this part of the source. */
  part?: Rect;
}

export function bitmap(w: number, h: number, data?: Uint32Array): Bitmap {
  return { w, h, data: data ?? new Uint32Array(w * h) };
}

/** Build a small picture from text rows; `key` names the colour of each character. */
export function fromRows(rows: readonly string[], key: Readonly<Record<string, Ink>>): Bitmap {
  const w = Math.max(...rows.map((r) => r.length));
  const out = bitmap(w, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = key[row[x]!];
      if (c === undefined && row[x] !== '.' && row[x] !== ' ')
        throw new Error(`No colour for "${row[x]}" in row ${y}: ${row}`);
      out.data[y * w + x] = c ?? 0;
    }
  });
  return out;
}

/** Clear, or only a shadow: nothing solid has been drawn here. */
const isVeil = (c: Ink): boolean => c >>> 24 !== 255;
const veil = (c: Ink, levels: number): Ink => (Math.min(235, (c >>> 24) + levels * 42) << 24) >>> 0;
const level = (part: number): number => Math.round(part * 255);

export class Surface implements Bitmap {
  readonly w: number;
  readonly h: number;
  readonly data: Uint32Array;
  /** The same memory as bytes, for `ImageData`. */
  readonly bytes: Uint8ClampedArray<ArrayBuffer>;
  /** Set to a list to collect notes about everything drawn: only checks ask for them. */
  notes: Note[] | null = null;
  private clipBox: Rect;

  /** `data` is a picture that exists already, to draw over it. */
  constructor(w: number, h: number, data = new Uint32Array(w * h)) {
    if (data.length !== w * h) throw new Error(`No picture of ${w}x${h}: ${data.length} pixels`);
    this.w = w;
    this.h = h;
    this.data = data;
    this.bytes = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    this.clipBox = { x: 0, y: 0, w, h };
  }

  clear(c: Ink = 0): void {
    this.data.fill(c);
  }

  /** Replace everything with a picture of the same size. */
  copy(src: Bitmap): void {
    if (src.w !== this.w || src.h !== this.h) throw new Error('Pictures differ in size');
    this.data.set(src.data);
  }

  /** Limit drawing to a box while `draw` runs. Boxes nest. */
  clip(box: Rect, draw: () => void): void {
    const old = this.clipBox;
    const x0 = Math.max(old.x, box.x);
    const y0 = Math.max(old.y, box.y);
    this.clipBox = {
      x: x0,
      y: y0,
      w: Math.max(0, Math.min(old.x + old.w, box.x + box.w) - x0),
      h: Math.max(0, Math.min(old.y + old.h, box.y + box.h) - y0),
    };
    try {
      draw();
    } finally {
      this.clipBox = old;
    }
  }

  note(kind: Note['kind'], x: number, y: number, w: number, h: number, text = ''): void {
    this.notes?.push({ kind, x, y, w, h, text });
  }

  private inside(x: number, y: number): boolean {
    const c = this.clipBox;
    return x >= c.x && y >= c.y && x < c.x + c.w && y < c.y + c.h;
  }

  set(x: number, y: number, c: Ink): void {
    if (this.inside(x, y)) this.data[y * this.w + x] = c;
  }

  get(x: number, y: number): Ink {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.data[y * this.w + x]!;
  }

  rect(x: number, y: number, w: number, h: number, c: Ink): void {
    const { data } = this;
    const { x0, x1, y0, y1 } = this.within(x, y, w, h);
    for (let row = y0 * this.w; row < y1 * this.w; row += this.w)
      for (let i = row + x0; i < row + x1; i++) data[i] = c;
  }

  /**
   * Darken what is already there by whole colour levels (the console's shadow mode). Where nothing
   * is drawn yet, a see-through black does the same to the match that lies under this picture.
   */
  shade(x: number, y: number, w: number, h: number, levels = 2): void {
    this.repaint(x, y, w, h, (c) => (isVeil(c) ? veil(c, levels) : shift(c, -levels)));
  }

  /** Add coloured light: raise red, green and blue by whole levels (the console's highlight mode). */
  tint(x: number, y: number, w: number, h: number, add: readonly [number, number, number]): void {
    const most = Math.max(...add, 1);
    const glow =
      (((50 + most * 28) << 24) |
        (level(add[2] / most) << 16) |
        (level(add[1] / most) << 8) |
        level(add[0] / most)) >>>
      0;
    this.repaint(x, y, w, h, (c) => (isVeil(c) ? glow : tinted(c, add)));
  }

  /** Give every pixel of a box a new colour that depends on its old one. */
  private repaint(x: number, y: number, w: number, h: number, to: (c: Ink) => Ink): void {
    const { data } = this;
    const { x0, x1, y0, y1 } = this.within(x, y, w, h);
    // neighbours often have the same colour
    let last = -1;
    let out = 0;
    for (let row = y0 * this.w; row < y1 * this.w; row += this.w) {
      for (let i = row + x0; i < row + x1; i++) {
        const c = data[i]!;
        if (c !== last) [last, out] = [c, to(c)];
        data[i] = out;
      }
    }
  }

  /** The part of a box that may be drawn on. */
  private within(x: number, y: number, w: number, h: number) {
    const c = this.clipBox;
    return {
      x0: Math.max(x, c.x),
      x1: Math.min(x + w, c.x + c.w),
      y0: Math.max(y, c.y),
      y1: Math.min(y + h, c.y + c.h),
    };
  }

  blit(src: Bitmap, x: number, y: number, o: BlitOptions = {}): void {
    if (!Number.isInteger(x) || !Number.isInteger(y))
      throw new Error(`Off the pixel grid: ${x}, ${y}`);
    const p = o.part ?? { x: 0, y: 0, w: src.w, h: src.h };
    if (this.notes)
      for (const n of src.notes ?? []) this.notes.push({ ...n, x: n.x + x, y: n.y + y });
    const { data } = this;
    const { flipX = false, flipY = false, flat } = o;
    const { x0, x1, y0, y1 } = this.within(x, y, p.w, p.h);
    const step = flipX ? -1 : 1;
    const column = p.x + (flipX ? p.w - 1 - (x0 - x) : x0 - x);
    for (let py = y0; py < y1; py++) {
      let from = (p.y + (flipY ? p.h - 1 - (py - y) : py - y)) * src.w + column;
      let to = py * this.w + x0;
      for (let px = x0; px < x1; px++, from += step, to++) {
        const c = src.data[from]!;
        if (c !== 0) data[to] = flat ?? c;
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, c: Ink, thick = 1): void {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    let [x, y] = [x0, y0];
    for (;;) {
      this.rect(x, y, thick, thick, c);
      if (x === x1 && y === y1) return;
      const e2 = 2 * e;
      if (e2 >= dy) {
        e += dy;
        x += sx;
      }
      if (e2 <= dx) {
        e += dx;
        y += sy;
      }
    }
  }
}
