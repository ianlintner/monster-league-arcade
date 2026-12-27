/**
 * Letters: reads the hand-drawn shapes in `fonts/`, colours them (outline, chiselled edges, drop
 * shadow) and sets lines of text. Capitals only, like the era; small letters are shown as capitals.
 */
import { BLACK, BONE, GOLD, PLUM, ink, type Ink } from './colors';
import { bitmap, type Bitmap, type Surface } from './surface';
import { HEAD_BLOCKS, HEAD_ROWS } from './fonts/head';
import { SMALL_BLOCKS, SMALL_ROWS } from './fonts/small';
import { TEXT_BLOCKS, TEXT_ROWS } from './fonts/text';

/**
 * `small` 8 pixels tall, `text` 10, `head` 16, `mega` 32. `tall` (12) and `high` (14) are the text
 * letters again for windows where a game pixel is so small that 10 of them are hard to read.
 */
export type FontName = 'small' | 'text' | 'tall' | 'high' | 'head' | 'mega';

/** A letter as solid or empty cells. */
export interface Shape {
  w: number;
  h: number;
  solid: Uint8Array;
}

export interface TextStyle {
  /** Face colours from top row to bottom row. */
  face: readonly Ink[];
  /** Edge facets of the chisel: top, left, right, bottom. */
  chisel?: readonly [Ink, Ink, Ink, Ink];
  outline?: Ink;
  /** Hard shadow one pixel down and right of the outline. */
  drop?: Ink;
}

export const STYLES = {
  bone: {
    face: [BONE[1]!, BONE[1]!, ink('766'), ink('766'), BONE[2]!],
    outline: BLACK,
    drop: BLACK,
  },
  dim: { face: [ink('665'), ink('655'), ink('554')], outline: BLACK, drop: BLACK },
  gold: { face: [GOLD[1]!, GOLD[2]!, GOLD[3]!, GOLD[4]!], outline: BLACK, drop: BLACK },
  blood: { face: [ink('766'), ink('733'), ink('711'), ink('600')], outline: PLUM, drop: BLACK },
  chalk: { face: [ink('676'), ink('565')] },
  stone: {
    face: [BONE[1]!, BONE[1]!, BONE[2]!, BONE[2]!, BONE[3]!],
    chisel: [BONE[0]!, BONE[0]!, BONE[4]!, BONE[5]!],
    outline: PLUM,
    drop: BLACK,
  },
  goldStone: {
    face: [GOLD[1]!, GOLD[2]!, GOLD[2]!, GOLD[3]!, GOLD[3]!, GOLD[4]!],
    chisel: [GOLD[0]!, GOLD[0]!, GOLD[5]!, GOLD[6]!],
    outline: PLUM,
    drop: BLACK,
  },
  bloodStone: {
    face: [ink('744'), ink('722'), ink('711'), ink('600'), ink('500')],
    chisel: [ink('776'), ink('765'), ink('300'), ink('200')],
    outline: PLUM,
    drop: BLACK,
  },
} satisfies Record<string, TextStyle>;

export type StyleName = keyof typeof STYLES;

interface Font {
  rows: number;
  gap: number;
  space: number;
  /** Width of the chisel cut. */
  bevel: number;
  shapes: Map<string, Shape>;
}

/** Marks above or below a capital, for names. Rows are drawn upward from the cap line. */
const MARKS: Readonly<Record<string, readonly string[]>> = {
  '\u0300': ['##..', '.##.'],
  '\u0301': ['..##', '.##.'],
  '\u0302': ['.##.', '#..#'],
  '\u0303': ['.#.#', '#.#.'],
  '\u0308': ['##.##', '##.##'],
  '\u030a': ['.##.', '#..#', '.##.'],
  '\u030c': ['#..#', '.##.'],
};
const CEDILLA = '\u0327';

function readBlocks(blocks: readonly string[], rows: number): Map<string, Shape> {
  const out = new Map<string, Shape>();
  for (const block of blocks) {
    const [heads, ...lines] = block.trim().split('\n');
    const names = heads!.trim().split(/ +/);
    const cells = lines.map((l) => l.trim().split(/ +/));
    if (cells.length !== rows) throw new Error(`Font block needs ${rows} rows: ${heads}`);
    names.forEach((name, i) => {
      const w = cells[0]![i]!.length;
      const solid = new Uint8Array(w * rows);
      cells.forEach((row, y) => {
        if (row.length !== names.length || row[i]!.length !== w)
          throw new Error(`Uneven letter ${name}, row ${y}`);
        [...row[i]!].forEach((c, x) => (solid[y * w + x] = c === '#' ? 1 : 0));
      });
      out.set(name, { w, h: rows, solid });
    });
  }
  return out;
}

/** Double a shape and redraw its slopes in single steps, so big letters are as fine as small ones. */
export function grow(s: Shape): Shape {
  const at = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= s.w || y >= s.h ? 0 : s.solid[y * s.w + x]!;
  const w = s.w * 2;
  const solid = new Uint8Array(w * s.h * 2);
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const p = at(x, y);
      const [up, right, left, down] = [at(x, y - 1), at(x + 1, y), at(x - 1, y), at(x, y + 1)];
      const i = y * 2 * w + x * 2;
      solid[i] = left === up && left !== down && up !== right ? up : p;
      solid[i + 1] = up === right && up !== left && right !== down ? right : p;
      solid[i + w] = down === left && down !== right && left !== up ? left : p;
      solid[i + w + 1] = right === down && right !== up && down !== left ? down : p;
    }
  return { w, h: s.h * 2, solid };
}

/** Rows of a text letter that run straight in nearly every sign: doubling them keeps all strokes. */
const STRAIGHT = { tall: [3, 7], high: [2, 3, 7, 7] } as const;

/** The same letter with some of its rows repeated. */
function stretch({ w, h, solid }: Shape, rows: readonly number[]): Shape {
  const order = [...Array.from({ length: h }, (_, y) => y), ...rows].sort((a, b) => a - b);
  const out = new Uint8Array(w * order.length);
  order.forEach((from, to) => out.set(solid.subarray(from * w, (from + 1) * w), to * w));
  return { w, h: order.length, solid: out };
}

const cache = new Map<FontName, Font>();

export function font(name: FontName): Font {
  const known = cache.get(name);
  if (known) return known;
  let made: Font;
  if (name === 'small')
    made = { rows: SMALL_ROWS, gap: 1, space: 4, bevel: 0, shapes: readBlocks(SMALL_BLOCKS, 8) };
  else if (name === 'text')
    made = { rows: TEXT_ROWS, gap: 1, space: 5, bevel: 0, shapes: readBlocks(TEXT_BLOCKS, 10) };
  else if (name === 'tall' || name === 'high') {
    const text = font('text');
    const shapes = new Map(
      [...text.shapes].map(([k, v]) => [k, stretch(v, STRAIGHT[name])] as const),
    );
    made = { ...text, rows: text.rows + STRAIGHT[name].length, shapes };
  } else if (name === 'head')
    made = { rows: HEAD_ROWS, gap: 1, space: 7, bevel: 1, shapes: readBlocks(HEAD_BLOCKS, 16) };
  else {
    const small = font('head');
    const shapes = new Map([...small.shapes].map(([k, v]) => [k, grow(v)] as const));
    made = { rows: HEAD_ROWS * 2, gap: 2, space: 14, bevel: 2, shapes };
  }
  cache.set(name, made);
  return made;
}

/** Capital height of a font in game pixels. */
export const capHeight = (name: FontName): number => font(name).rows;

interface Letter {
  shape: Shape;
  marks: string[];
}

/** Lines that were split before: the same few are measured and drawn in every frame. */
const split = new Map<string, readonly (Letter | null)[]>();

/** Split text into letters; accents become marks on the plain letter. Unknown signs show as "?". */
function letters(name: FontName, text: string): readonly (Letter | null)[] {
  const key = `${name}/${text}`;
  const known = split.get(key);
  if (known) return known;
  const f = font(name);
  const out: (Letter | null)[] = [];
  const plain = text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/ß/g, '\u1e9e')
    .toUpperCase()
    .replace(/\u1e9e/g, 'ß')
    .normalize('NFD');
  for (const c of plain) {
    if (/\s/.test(c)) out.push(null);
    else if (c in MARKS || c === CEDILLA) out[out.length - 1]?.marks.push(c);
    else {
      const shape = f.shapes.get(c) ?? (c === '—' ? f.shapes.get('–') : undefined);
      out.push({ shape: shape ?? f.shapes.get('?')!, marks: [] });
    }
  }
  if (split.size > 2000) split.clear();
  split.set(key, out);
  return out;
}

/** True when every sign of `text` has its own drawing in the font. */
export function canWrite(name: FontName, text: string): boolean {
  const f = font(name);
  const plain = text
    .replace(/ß/g, '\u1e9e')
    .toUpperCase()
    .replace(/\u1e9e/g, 'ß')
    .normalize('NFD');
  return [...plain].every((c) => /\s/.test(c) || c in MARKS || c === CEDILLA || f.shapes.has(c));
}

export function textWidth(name: FontName, text: string): number {
  const f = font(name);
  const all = letters(name, text);
  return all.reduce((w, l) => w + (l ? l.shape.w + f.gap : f.space), all.length ? -f.gap : 0);
}

const PAD = 1;
const inked = new Map<string, Bitmap>();
let styleIds = new WeakMap<object, number>();
let nextStyle = 1;
const shapeIds = new WeakMap<object, number>();
let nextShape = 1;

function idOf(map: WeakMap<object, number>, key: object, fresh: () => number): number {
  let id = map.get(key);
  if (!id) map.set(key, (id = fresh()));
  return id;
}

/** Colour one letter. The result has a one-pixel margin at the top left and two at the bottom right. */
export function inkShape(s: Shape, st: TextStyle, bevel: number): Bitmap {
  const key = `${idOf(shapeIds, s, () => nextShape++)}/${idOf(styleIds, st, () => nextStyle++)}`;
  const known = inked.get(key);
  if (known) return known;
  const out = bitmap(s.w + PAD * 3, s.h + PAD * 3);
  const at = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < s.w && y < s.h && s.solid[y * s.w + x] === 1;
  const reach = (x: number, y: number, dx: number, dy: number): number => {
    let n = 1;
    while (n <= bevel && at(x + dx * n, y + dy * n)) n++;
    return n;
  };
  for (let y = -PAD; y < s.h + PAD * 2; y++)
    for (let x = -PAD; x < s.w + PAD * 2; x++) {
      let c: Ink = 0;
      if (at(x, y)) {
        c = st.face[Math.min(st.face.length - 1, Math.floor((y * st.face.length) / s.h))]!;
        if (st.chisel) {
          const d = [reach(x, y, 0, -1), reach(x, y, -1, 0), reach(x, y, 1, 0), reach(x, y, 0, 1)];
          const near = Math.min(...d);
          if (near <= bevel) c = st.chisel[d.indexOf(near)]!;
        }
      } else if (st.outline && touches(at, x, y)) c = st.outline;
      else if (st.drop && (at(x - 1, y - 1) || touches(at, x - 1, y - 1))) c = st.drop;
      out.data[(y + PAD) * out.w + x + PAD] = c;
    }
  inked.set(key, out);
  return out;
}

function touches(at: (x: number, y: number) => boolean, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy)) return true;
  return false;
}

export interface TextOptions {
  font?: FontName;
  style?: StyleName | TextStyle;
  align?: 'left' | 'center' | 'right';
}

/** Draw one line. `x`, `y` is the top left (or top middle, top right) of the capitals themselves. */
export function drawText(
  s: Surface,
  text: string,
  x: number,
  y: number,
  o: TextOptions = {},
): number {
  const name = o.font ?? 'text';
  const f = font(name);
  const style = typeof o.style === 'object' ? o.style : STYLES[o.style ?? 'bone'];
  const width = textWidth(name, text);
  let cx = o.align === 'center' ? x - Math.floor(width / 2) : o.align === 'right' ? x - width : x;
  s.note('text', cx, y, width, f.rows, text);
  for (const l of letters(name, text)) {
    if (!l) {
      cx += f.space;
      continue;
    }
    s.blit(inkShape(l.shape, style, f.bevel), cx - PAD, y - PAD);
    for (const m of l.marks) drawMark(s, m, cx, y, l.shape, style);
    cx += l.shape.w + f.gap;
  }
  return width;
}

function drawMark(s: Surface, mark: string, x: number, y: number, on: Shape, st: TextStyle): void {
  const rows = mark === CEDILLA ? ['.##', '##.'] : MARKS[mark]!;
  const left = x + Math.floor((on.w - rows[0]!.length) / 2);
  const top = mark === CEDILLA ? y + on.h : y - rows.length;
  rows.forEach((row, dy) =>
    [...row].forEach((c, dx) => {
      if (c === '#') s.set(left + dx, top + dy, st.face[0]!);
    }),
  );
}

/**
 * Break a line at spaces so each part fits `width`. A word that is too long on its own breaks after
 * its hyphens; without one it stays whole.
 */
export function wrap(name: FontName, text: string, width: number): string[] {
  const out: string[] = [];
  const add = (part: string, glue: string): void => {
    const joined = out.length ? out[out.length - 1] + glue + part : part;
    if (out.length && textWidth(name, joined) <= width) out[out.length - 1] = joined;
    else out.push(part);
  };
  for (const word of text.trim().split(/\s+/)) {
    const parts = textWidth(name, word) > width ? word.split(/(?<=-)(?=.)/) : [word];
    parts.forEach((part, i) => add(part, i ? '' : ' '));
  }
  return out;
}

/** As many lines as `wrap`, but about equally long: better for centred text. */
export function wrapEven(name: FontName, text: string, width: number): string[] {
  const best = wrap(name, text, width);
  // never so narrow that a word would be split that fits as a whole
  const word = Math.max(...text.split(/\s+/).map((w) => textWidth(name, w)));
  let [low, high] = [Math.min(width, Math.max(Math.floor(width / 2), word)), width];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (wrap(name, text, mid).length > best.length) low = mid + 1;
    else high = mid;
  }
  return wrap(name, text, high);
}

export interface Fitted {
  font: FontName;
  lines: string[];
  width: number;
}

/** The first font (largest first) that sets the text inside `width` in at most `lines` even lines. */
export function fitText(
  text: string,
  width: number,
  fonts: readonly FontName[],
  lines = 1,
): Fitted {
  let last: Fitted | null = null;
  for (const name of fonts) {
    for (let n = 1; n <= lines; n++) {
      const parts = n === 1 ? [text] : wrapEven(name, text, width);
      const w = Math.max(...parts.map((p) => textWidth(name, p)));
      last = { font: name, lines: parts, width: w };
      if (parts.length <= lines && w <= width) return last;
    }
  }
  return last!;
}

/** Test helper: forget inked letters. */
export function forgetInk(): void {
  inked.clear();
  styleIds = new WeakMap();
}
