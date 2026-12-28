/**
 * Button badges, all round like the target pictures: a ring for pads, a typewriter key with a lip for
 * keyboards, a filled ring for touch. Longer names (Space, Start) get a wide cap.
 */
import { BLACK, PIT, shift, ink, type Ink } from './colors';
import type { BadgeLook, Sign } from './device';
import { capHeight, drawText, textWidth, type TextStyle } from './font';
import { bitmap, fromRows, type Bitmap } from './surface';
import type { Ui } from './ui';

/** Size of a round badge with its black edge: 19 pixels, more where its letter has to be taller. */
export const badgeSize = (ui: Ui): number => capHeight(ui.plain) + 9;

export const SIGNS: Readonly<Record<Sign, readonly string[]>> = {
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

/** A filled disc of `n` pixels with a coloured ring and a black edge. */
function disc(look: BadgeLook, n: number): Bitmap {
  const out = bitmap(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 1 - n / 2) - n / 2;
      let c: Ink = 0;
      if (d <= -2.9) c = look.shape === 'tap' ? look.dark : PIT;
      else if (d <= -1.2)
        c = x + y < n - 7 ? shift(look.ring, 1) : x + y > n + 6 ? shift(look.ring, -1) : look.ring;
      else if (d <= -0.2) c = BLACK;
      out.data[y * n + x] = c;
    }
  return out;
}

/** A round typewriter key seen slightly from the front: the ring stands on a dark lip. */
function typeKey(look: BadgeLook, n: number): Bitmap {
  const out = bitmap(n, n + 1);
  for (let y = 0; y < n + 1; y++)
    for (let x = 0; x < n; x++) {
      const face = Math.hypot(x + 0.5 - n / 2, y + 1 - n / 2) - n / 2;
      const low = Math.hypot(x + 0.5 - n / 2, y - 0.8 - n / 2) - n / 2;
      let c: Ink = 0;
      if (face <= -2.9) c = PIT;
      else if (face <= -1.3) c = y < 4 ? shift(look.ring, 1) : look.ring;
      else if (low <= -1.3) c = look.dark;
      else if (Math.min(face, low) <= -0.3) c = BLACK;
      out.data[y * n + x] = c;
    }
  return out;
}

/** A wide key for a longer name: square cap with a coloured rim and a front face below it. */
function cap(look: BadgeLook, w: number, n: number): Bitmap {
  const out = bitmap(w, n);
  const put = (x: number, y: number, c: Ink): void => {
    out.data[y * w + x] = c;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < w; x++) {
      const cut = (y === 0 || y === n - 1) && (x === 0 || x === w - 1);
      if (cut) continue;
      const side = Math.min(x, w - 1 - x);
      if (side === 0 || y === 0 || y === n - 1) put(x, y, BLACK);
      else if (y >= n - 4) put(x, y, y === n - 4 ? shift(look.ring, -2) : look.dark);
      else if (side === 1 || y === 1 || y === n - 5)
        put(x, y, y === 1 || x === 1 ? shift(look.ring, 1) : look.ring);
      else put(x, y, PIT);
    }
  return out;
}

const isWide = (look: BadgeLook): boolean => !look.sign && look.label.length > 1;

export const badgeWidth = (ui: Ui, look: BadgeLook): number =>
  isWide(look) ? textWidth(ui.fine, look.label) + 10 : badgeSize(ui);

/** Draw a badge with its top left at x, y. Returns its width. */
export function drawBadge(ui: Ui, look: BadgeLook, x: number, y: number, down = false): number {
  const { s } = ui;
  const n = badgeSize(ui);
  const w = badgeWidth(ui, look);
  const wide = isWide(look);
  const top = y + (down ? 1 : 0);
  s.blit(wide ? cap(look, w, n) : look.shape === 'key' ? typeKey(look, n) : disc(look, n), x, top);
  s.note('room', x, top, w, n);
  if (look.sign) {
    const pic = fromRows(SIGNS[look.sign], { '#': look.ring, o: shift(look.ring, -3) });
    s.blit(pic, x + ((n - 7) >> 1), top + ((n - 8) >> 1));
    return w;
  }
  const font = wide ? ui.fine : ui.plain;
  // the face of a wide key ends above its front, the ring is one row above the middle
  const face = wide ? n - 3 : n - 1;
  drawText(
    s,
    look.label,
    x + Math.floor((w - textWidth(font, look.label)) / 2),
    top + ((face - capHeight(font)) >> 1),
    { font, style: faceStyle(look.shape === 'tap' ? ink('777') : look.ring) },
  );
  return w;
}
