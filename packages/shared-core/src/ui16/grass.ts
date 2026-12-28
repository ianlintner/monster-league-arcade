/**
 * The field in front of the title: dry turf, tufts that grow towards the viewer, and the
 * bank of dark earth that carries the start line.
 */
import { grain } from './carve';
import { BLACK, PLUM, ink } from './colors';
import { cached } from './frame';
import { Surface, fromRows, type Bitmap } from './surface';

/** Dry turf in moonlight: colour and the share of the ground that shows it, far away and up close. */
const TURF: readonly (readonly [number, number, number])[] = [
  [ink('110'), 0, 0.05],
  [ink('121'), 0.1, 0.12],
  [ink('221'), 0.74, 0.45],
  [ink('321'), 0, 0.12],
  [ink('332'), 0.16, 0.26],
];

/** `v` from 0 to 1 picks a colour, `near` from 0 to 1 how much of the close mix to use. */
function turf(v: number, near: number): number {
  let sum = 0;
  for (const [c, far, close] of TURF) {
    sum += far + (close - far) * near;
    if (v <= sum) return c;
  }
  return TURF[2]![0];
}

const PALETTE = {
  K: ink('110'),
  d: ink('121'),
  m: ink('221'),
  l: ink('331'),
  t: ink('442'),
  T: ink('553'),
};

/** Tufts from far to near. */
const TUFTS: readonly Bitmap[] = [
  ['t.t', 'mlm'],
  ['.t...t.', '.l.t.l.', 'mlmlmlm', 'KmlmlmK'],
  ['..t....t..', 't.l..t.l..', 'l.lt.l.m.t', 'mlmltlmmtl', 'dmlmlmdmlm', '.KdmKdmdK.'],
  [
    '...t.....t...',
    '...l..T..l...',
    't..l..l.tm..t',
    'l.tl.tl.lm..l',
    'm.lmtlm.lmt.l',
    'mllmlmmllmlml',
    'dmlmlmdmlmlmd',
    '.KdmKdmdKdmK.',
  ],
  [
    '.......T.........',
    't......l....T....',
    '.l..t..lt...l....',
    '.tl..l.ll..tl..t.',
    '..ll.lt.lm.lm.l..',
    't..lm.l.lm.m.tl.T',
    '.lt.ml.mlmtmllm.l',
    '..lmmlmmlmmlmmlm.',
    'dmdlmmdlmmdmlmdmd',
    '.KdmKdmKddmKdmdK.',
  ],
].map((rows) => fromRows(rows, PALETTE));

const GROUND: ReadonlySet<number> = new Set(['110', '010', '121', '221', '011'].map(ink));
const PAINT: ReadonlySet<number> = new Set(['443', '554'].map(ink));

/** Turn flat ground from row `top` down into dry turf, wear off some paint and grow tufts. */
export function growGrass(s: Surface, top: number): void {
  const deep = Math.max(1, s.h - top);
  for (let y = top + 2; y < s.h; y++) {
    const near = (y - top) / deep;
    const slide = Math.floor(grain(y, 4, 62) * 8);
    for (let x = 0; x < s.w; x++) {
      const c = s.get(x, y);
      if (PAINT.has(c))
        s.set(x, y, grain(x, y, 59) > 0.8 ? ink('332') : ink(near > 0.3 ? '554' : '443'));
      // flecks two pixels wide, gathered into soft patches
      else if (GROUND.has(c))
        s.set(
          x,
          y,
          turf(grain((x + slide) >> 1, y, 60) * 0.7 + grain(x >> 4, y >> 2, 61) * 0.3, near),
        );
    }
  }
  for (let y = top + 7, n = 0; y < s.h + 4; n++) {
    const near = Math.min(1, (y - top) / deep);
    const tuft = TUFTS[Math.min(4, Math.floor(near * 4.6 + grain(n, 2, 63) * 0.8))]!;
    const wide = 16 + Math.round(near * 26);
    for (let x = -Math.floor(grain(n, 1, 63) * wide); x < s.w; x += wide) {
      const g = grain(x, n, 64);
      if (g < 0.72 - near * 0.3) continue;
      const at = x + Math.floor(grain(x, n, 65) * wide * 0.7);
      s.blit(tuft, at, y - tuft.h + Math.floor(g * 4), { flipX: g > 0.84 });
    }
    y += 4 + Math.round(near * 9);
  }
}

/** A mound of dark earth with a fringe of grass, `half` pixels wide to each side of `mid`. */
export function drawBank(s: Surface, mid: number, y: number, half: number): void {
  const from = Math.max(0, mid - half);
  const wide = Math.min(s.w, mid + half) - from;
  if (wide <= 0 || y >= s.h) return;
  const pic = cached(`bank/${wide}/${s.h - y}/${half}/${mid - from}`, () => {
    const out = new Surface(wide, s.h - y);
    const crest = (x: number): number => {
      const far = Math.max(0, Math.abs(x - (mid - from)) / half - 0.45) / 0.55;
      const swell = Math.sin(x / 17 + 1.2) + Math.sin(x / 7.3) * 0.6;
      return 8 + Math.round(far ** 1.7 * (out.h - 8) + swell + grain(x >> 2, 3, 66));
    };
    for (let x = 0; x < wide; x++)
      for (let r = crest(x); r < out.h; r++) {
        const down = r - crest(x);
        const g = grain(x >> 1, r, 67);
        out.set(
          x,
          r,
          down === 0 ? ink('110') : down < 3 && g > 0.6 ? ink('210') : g > 0.7 ? BLACK : PLUM,
        );
      }
    for (let x = -4, n = 0; x < wide; n++) {
      const g = grain(n, 5, 68);
      const tuft = TUFTS[g > 0.78 ? 4 : g > 0.42 ? 3 : g > 0.18 ? 2 : 1]!;
      const foot = crest(Math.max(0, Math.min(wide - 1, x + (tuft.w >> 1))));
      if (foot < out.h)
        out.blit(tuft, x, foot - tuft.h + 3, { flipX: g * 10 - Math.floor(g * 10) > 0.5 });
      x += Math.round(tuft.w * (0.55 + g * 0.3));
    }
    return out;
  });
  s.blit(pic, from, y);
}
