/**
 * Button badges, all round like the target pictures: a ring for pads, a typewriter key with a lip for
 * keyboards, a filled ring for touch. Longer names (Space, Start) get a wide cap.
 */
import { BLACK, PIT, shift, ink, type Ink } from './colors';
import type { BadgeLook, Sign } from './device';
import { drawText, textWidth, type TextStyle } from './font';
import { bitmap, fromRows, type Bitmap, type Surface } from './surface';

export const BADGE = 17;

const SIGNS: Record<Sign, readonly string[]> = {
  cross: ['##...##', '###.###', '.#####.', '..###..', '.#####.', '###.###', '##...##'],
  circle: ['.#####.', '##...##', '#.....#', '#.....#', '#.....#', '##...##', '.#####.'],
  square: ['#######', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#######'],
  south: ['...o...', '..o.o..', '.......', 'o.....o', '.......', '..###..', '..###..'],
  east: ['...o...', '.......', '.....##', 'o....##', '.....##', '.......', '...o...'],
  west: ['...o...', '.......', '##.....', '##....o', '##.....', '.......', '...o...'],
};

const faces = new Map<Ink, TextStyle>();
function faceStyle(c: Ink): TextStyle {
  let st = faces.get(c);
  if (!st) faces.set(c, (st = { face: [shift(c, 1), c, c, c] }));
  return st;
}

/** A filled disc with a coloured ring: 17 pixels, two-pixel ring, black edge. */
function disc(look: BadgeLook): Bitmap {
  const out = bitmap(BADGE, BADGE);
  const m = BADGE / 2;
  for (let y = 0; y < BADGE; y++)
    for (let x = 0; x < BADGE; x++) {
      const d = Math.hypot(x + 0.5 - m, y + 0.5 - m);
      let c: Ink = 0;
      if (d <= 6.2) c = look.shape === 'tap' ? look.dark : PIT;
      else if (d <= 7.6) c = x + y < BADGE - 6 ? shift(look.ring, 1) : x + y > BADGE + 5 ? shift(look.ring, -1) : look.ring;
      else if (d <= 8.6) c = BLACK;
      out.data[y * BADGE + x] = c;
    }
  return out;
}

/** A round key seen slightly from the front: the same ring, a pixel smaller, standing on a dark lip. */
function typeKey(look: BadgeLook): Bitmap {
  const out = bitmap(BADGE, BADGE + 1);
  const m = BADGE / 2;
  for (let y = 0; y < BADGE + 1; y++)
    for (let x = 0; x < BADGE; x++) {
      const face = Math.hypot(x + 0.5 - m, y + 0.5 - 7.5);
      const low = Math.hypot(x + 0.5 - m, y + 0.5 - 9.8);
      let c: Ink = 0;
      if (face <= 5.9) c = PIT;
      else if (face <= 7) c = y < 4 ? shift(look.ring, 1) : look.ring;
      else if (low <= 7) c = look.dark;
      else if (Math.min(face, low) <= 8.1 || (Math.abs(x + 0.5 - m) < 8.4 && y > 7 && y < 11)) c = BLACK;
      out.data[y * BADGE + x] = c;
    }
  return out;
}

/** A key: square cap with a coloured rim and a front face below it. */
function key(look: BadgeLook, w: number): Bitmap {
  const out = bitmap(w, BADGE);
  const put = (x: number, y: number, c: Ink): void => {
    out.data[y * w + x] = c;
  };
  for (let y = 0; y < BADGE; y++)
    for (let x = 0; x < w; x++) {
      const cut = (y === 0 || y === BADGE - 1) && (x === 0 || x === w - 1);
      if (cut) continue;
      const side = Math.min(x, w - 1 - x);
      if (side === 0 || y === 0 || y === BADGE - 1) put(x, y, BLACK);
      else if (y >= BADGE - 4) put(x, y, y === BADGE - 4 ? shift(look.ring, -2) : look.dark);
      else if (side === 1 || y === 1 || y === BADGE - 5) put(x, y, y === 1 || x === 1 ? shift(look.ring, 1) : look.ring);
      else put(x, y, PIT);
    }
  return out;
}

export function badgeWidth(look: BadgeLook): number {
  if (look.sign || look.label.length === 1) return BADGE;
  return textWidth('small', look.label) + 10;
}

/** Draw a badge with its top left at x, y. Returns its width. */
export function drawBadge(s: Surface, look: BadgeLook, x: number, y: number, down = false): number {
  const w = badgeWidth(look);
  const dy = down ? 1 : 0;
  const wide = w > BADGE;
  const keyed = look.shape === 'key' && !wide;
  s.blit(wide ? key(look, w) : keyed ? typeKey(look) : disc(look), x, y + dy);
  const top = y + dy + (wide || keyed ? 3 : 4);
  if (look.sign) {
    const pic = fromRows(SIGNS[look.sign], { '#': look.ring, o: shift(look.ring, -3) });
    s.blit(pic, x + 5, y + dy + 5);
  } else {
    const style = faceStyle(look.shape === 'tap' ? ink('777') : look.ring);
    drawText(s, look.label, x + Math.floor((w - textWidth('small', look.label)) / 2), top, { font: 'small', style });
  }
  return w;
}
