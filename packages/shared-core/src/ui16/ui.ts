/** What every screen needs to draw itself: the picture, its size, the art and the player's device. */
import type { Art } from './art';
import type { Hands } from './device';
import { capHeight, type FontName } from './font';
import type { Grid } from './grid';
import { Surface, type Rect } from './surface';

/** The smallest finger target, in CSS pixels. */
export const TOUCH_CSS = 44;
/** The smallest text on phones, in CSS pixels. */
export const TEXT_CSS = 12;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Ui {
  s: Surface;
  w: number;
  h: number;
  /** CSS pixels per game pixel. */
  css: number;
  portrait: boolean;
  /** Font for small print: 8 pixels, or 10 where 8 would be under 12 CSS pixels. */
  fine: FontName;
  /** Game pixels that make a 44 CSS pixel target. */
  touch: number;
  /** Notches and rounded corners, in game pixels. */
  safe: Insets;
  art: Art;
  hands: Hands;
  /** The player asked for reduced motion: no slides, no shake. */
  calm: boolean;
}

export function makeUi(
  grid: Grid,
  art: Art,
  hands: Hands,
  o: { safe?: Partial<Insets>; calm?: boolean; surface?: Surface } = {},
): Ui {
  return {
    s: o.surface ?? new Surface(grid.w, grid.h),
    w: grid.w,
    h: grid.h,
    css: grid.css,
    portrait: grid.h > grid.w,
    fine: capHeight('small') * grid.css >= TEXT_CSS ? 'small' : 'text',
    touch: Math.ceil(TOUCH_CSS / grid.css),
    safe: { top: 0, right: 0, bottom: 0, left: 0, ...o.safe },
    art,
    hands,
    calm: o.calm ?? false,
  };
}

/** Something the player can touch. `box` is already grown to finger size. */
export interface Hot {
  id: string;
  box: Rect;
}

/** Grow a drawn box to finger size around its middle, kept inside the picture. */
export function hot(ui: Ui, id: string, box: Rect): Hot {
  const w = Math.max(box.w, ui.touch);
  const h = Math.max(box.h, ui.touch);
  const x = Math.min(Math.max(0, Math.round(box.x + box.w / 2 - w / 2)), Math.max(0, ui.w - w));
  const y = Math.min(Math.max(0, Math.round(box.y + box.h / 2 - h / 2)), Math.max(0, ui.h - h));
  return { id, box: { x, y, w, h } };
}

/** The topmost target under a point (later entries lie on top). */
export function pick(hots: readonly Hot[], x: number, y: number): string | null {
  for (let i = hots.length - 1; i >= 0; i--) {
    const b = hots[i]!.box;
    if (x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h) return hots[i]!.id;
  }
  return null;
}
