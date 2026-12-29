/** What every screen needs to draw itself: the picture, its size, the art and the player's device. */
import type { Art } from './art';
import type { Hands } from './device';
import { capHeight, type FontName } from './font';
import type { Grid } from './grid';
import { LED_HEIGHTS } from './led';
import { Surface, type Rect } from './surface';

/** The smallest finger target, in CSS pixels. */
export const TOUCH_CSS = 44;
/** The smallest text, in CSS pixels. */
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
  /** Font for small print: the smallest one, 8 pixels or more, that is 12 CSS pixels tall here. */
  fine: FontName;
  /** Font for everything else that is not a headline: 10 pixels or more, by the same rule. */
  plain: FontName;
  /** Rows of the clock's digits, by the same rule. */
  led: number;
  /** Game pixels that make a 44 CSS pixel target. */
  touch: number;
  /** Notches and rounded corners, in game pixels. */
  safe: Insets;
  art: Art;
  hands: Hands;
  /** The player asked for reduced motion: no slides, no shake. */
  calm: boolean;
  /** When this picture is drawn, on `InputManager.moment`: a press that comes later is for it. */
  moment: number;
}

/** The first size that is 12 CSS pixels tall in this window, or the last one there is. */
const legible = <T>(grid: Grid, sizes: readonly T[], rows: (size: T) => number): T =>
  sizes.find((size) => rows(size) * grid.css >= TEXT_CSS) ?? sizes[sizes.length - 1]!;

export function makeUi(
  grid: Grid,
  art: Art,
  hands: Hands,
  o: { safe?: Partial<Insets>; calm?: boolean; surface?: Surface; moment?: number } = {},
): Ui {
  return {
    s: o.surface ?? new Surface(grid.w, grid.h),
    w: grid.w,
    h: grid.h,
    css: grid.css,
    portrait: grid.h > grid.w,
    fine: legible<FontName>(grid, ['small', 'text', 'tall', 'high'], capHeight),
    plain: legible<FontName>(grid, ['text', 'tall', 'high'], capHeight),
    led: legible(grid, LED_HEIGHTS, (rows) => rows),
    touch: Math.ceil(TOUCH_CSS / grid.css),
    safe: { top: 0, right: 0, bottom: 0, left: 0, ...o.safe },
    art,
    hands,
    calm: o.calm ?? false,
    moment: o.moment ?? 0,
  };
}

/** The width that no notch or rounded corner covers: where it begins, its middle, how wide it is. */
export function across(ui: Ui): { x: number; mid: number; w: number } {
  const x = ui.safe.left;
  const w = ui.w - x - ui.safe.right;
  return { x, mid: x + Math.floor(w / 2), w };
}

/** The window without what a notch, a rounded corner or the bar of the system covers. */
export function room({ w, h, safe }: Ui): Rect {
  return {
    x: safe.left,
    y: safe.top,
    w: w - safe.left - safe.right,
    h: h - safe.top - safe.bottom,
  };
}

/** Something the player can touch. All of it lies in the `room`. */
export interface Hot {
  id: string;
  /** The part of its picture that can be seen right now. */
  seen: Rect;
  /** Where a finger counts: `seen`, and around a small picture a margin up to finger size. */
  box: Rect;
}

/** What two boxes share, or null when they do not touch. */
export function overlap(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/** One side of a target: `long` pixels from `at`, grown to `size` if it is less, within `all` from `from`. */
function grow(at: number, long: number, size: number, from: number, all: number): [number, number] {
  const now = Math.max(long, Math.min(size, all));
  const start = Math.round(at + long / 2 - now / 2);
  return [Math.max(from, Math.min(start, from + all - now)), now];
}

/**
 * The target for something drawn at `pic`, as a list: it is empty when nothing of it can be seen.
 * `view` is the part of the window that nothing covers. A whole picture gets a margin up to finger
 * size; one that is cut off because it still moves answers only where it is.
 */
export function hot(ui: Ui, id: string, pic: Rect, view: Rect = pic): Hot[] {
  const free = room(ui);
  const shown = overlap(pic, free);
  const seen = shown && overlap(shown, view);
  if (!seen) return [];
  if (seen.w < pic.w || seen.h < pic.h) return [{ id, seen, box: seen }];
  const [x, w] = grow(pic.x, pic.w, ui.touch, free.x, free.w);
  const [y, h] = grow(pic.y, pic.h, ui.touch, free.y, free.h);
  return [{ id, seen, box: { x, y, w, h } }];
}

/**
 * Button A wherever a finger comes down, for moments in which there is only one thing to do. What is
 * drawn at the top, like the score that pauses the match, stays a target of its own.
 */
export function anywhere(ui: Ui, hots: readonly Hot[]): Hot[] {
  const y = Math.max(0, ...hots.map(({ seen }) => seen.y + seen.h));
  return [...hots, ...hot(ui, 'A', { x: 0, y, w: ui.w, h: ui.h - y })];
}

const inside = (b: Rect, x: number, y: number): boolean =>
  x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;

/**
 * The target under a point. What is drawn there always wins (later entries lie on top); the margin
 * around a picture counts only where nothing else is drawn, and the nearer picture gets it.
 */
export function pick(hots: readonly Hot[], x: number, y: number): string | null {
  for (let i = hots.length - 1; i >= 0; i--) if (inside(hots[i]!.seen, x, y)) return hots[i]!.id;
  let best: string | null = null;
  let least = Infinity;
  for (const { id, seen, box } of hots) {
    if (!inside(box, x, y)) continue;
    const far = Math.hypot(
      Math.max(seen.x - x, 0, x - seen.x - seen.w),
      Math.max(seen.y - y, 0, y - seen.y - seen.h),
    );
    if (far < least) [best, least] = [id, far];
  }
  return best;
}
