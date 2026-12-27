/** Where everything on the title screen goes: the logo on top, and never over one of the two faces. */
import type { Rect } from './surface';
import type { Ui } from './ui';

/** Where the faces are in the two paintings. */
export const FACES = {
  reaper: { x: 88, y: 62, w: 54, h: 56 },
  vampire: { x: 56, y: 2, w: 46, h: 40 },
} as const;

/** The painted background: the row where the grass begins, and the last column of the moon. */
export const HORIZON = 167;
const MOON = 472;

/** Where the background starts, so that the whole moon is in the picture, and only once. */
export function skyLeft(w: number, pic: number): number {
  const middle = Math.floor((w - pic) / 2);
  // wider than the painting: the mirrored strip on the right ends before its moon
  if (w >= pic) return Math.max(middle, w - pic - (pic - MOON - 4));
  return Math.max(w - pic, Math.min(middle, w - MOON - 8));
}

interface Spot {
  x: number;
  y: number;
}
export interface TitleLayout {
  logo: Spot & { name: string };
  reaper: Spot;
  vampire: Spot;
  /** Row of the start line. */
  start: number;
  horizon: number;
}

const sizeOf = (ui: Ui, name: string): { w: number; h: number } =>
  ui.art.get(name) ?? { w: 0, h: 0 };
/** Row of the logo where the players stand beside each other. */
const topOf = (ui: Ui): number => ui.safe.top + 3;

/** The skeleton on the left, the vampire on the right, the logo between them. */
function beside(ui: Ui, name: string): TitleLayout {
  const [logo, reaper, vampire] = [
    sizeOf(ui, name),
    sizeOf(ui, 'title-reaper'),
    sizeOf(ui, 'title-vampire'),
  ];
  const mid = Math.floor((ui.w + ui.safe.left - ui.safe.right) / 2);
  const side = Math.max(0, Math.floor((ui.w - 480) / 2.4));
  const top = topOf(ui);
  return {
    logo: { name, x: Math.min(mid - Math.floor(logo.w / 2) + 6, ui.w - logo.w - 2), y: top },
    reaper: {
      x: side + 8 - Math.max(0, Math.floor((480 - ui.w) / 3)),
      y: Math.max(4, ui.h - reaper.h + 8),
    },
    vampire: {
      // in the narrowest windows his cape goes over the edge, not over the other face
      x: ui.w - vampire.w - side + (ui.w < 240 ? 8 : -6),
      y: Math.min(ui.h - vampire.h - 8, Math.max(Math.floor(ui.h * 0.35), top + logo.h - 10)),
    },
    start: ui.h - ui.safe.bottom - 25,
    horizon: Math.round(ui.h * 0.58),
  };
}

/** One above the other, the vampire in front at the lower right; spare rows go between them. */
function stacked(ui: Ui, name: string): TitleLayout {
  const [logo, reaper, vampire] = [
    sizeOf(ui, name),
    sizeOf(ui, 'title-reaper'),
    sizeOf(ui, 'title-vampire'),
  ];
  const mid = Math.floor((ui.w + ui.safe.left - ui.safe.right) / 2);
  const start = ui.h - ui.safe.bottom - 40;
  const high = ui.safe.top + Math.min(20, Math.floor(ui.h * 0.03));
  const spare = Math.max(0, start - 8 - high - logo.h - reaper.h - Math.floor(vampire.h * 0.55));
  const top = high + Math.floor(spare * 0.2);
  const reaperY = top + logo.h - 4 + Math.floor(spare * 0.15);
  const low = reaperY + reaper.h - Math.floor(vampire.h * 0.45) + Math.floor(spare * 0.45);
  return {
    logo: { name, x: mid - Math.floor(logo.w / 2), y: top },
    reaper: { x: Math.min(4, ui.w - reaper.w - 60), y: reaperY },
    vampire: {
      x: ui.w - vampire.w + (ui.w < 280 ? 10 : -2),
      y: Math.min(start - 8 - vampire.h, low),
    },
    start,
    horizon: Math.round(ui.h * 0.5),
  };
}

/** How much of a face can be seen, from 0 to 1: inside the window, and nothing painted over it. */
export function facesSeen(ui: Ui, at: TitleLayout): number {
  const spots = { reaper: at.reaper, vampire: at.vampire };
  const share = (who: keyof typeof FACES, over: readonly (Spot & { name: string })[]): number => {
    const own = ui.art.get(`title-${who}`);
    if (!own) return 1;
    const covers = over.flatMap((o) => {
      const pic = ui.art.get(o.name);
      return pic ? [{ ...o, pic }] : [];
    });
    const face: Rect = FACES[who];
    let [all, seen] = [0, 0];
    for (let y = face.y; y < face.y + face.h; y += 2)
      for (let x = face.x; x < face.x + face.w; x += 2) {
        if (!own.data[y * own.w + x]) continue;
        all++;
        const [px, py] = [spots[who].x + x, spots[who].y + y];
        if (px < 0 || py < 0 || px >= ui.w || py >= ui.h) continue;
        if (covers.every((o) => solid(o.pic, px - o.x, py - o.y) === 0)) seen++;
      }
    return seen / Math.max(1, all);
  };
  const vampire = { name: 'title-vampire', ...at.vampire };
  return Math.min(share('reaper', [vampire, at.logo]), share('vampire', [at.logo]));
}
const solid = (pic: { w: number; h: number; data: Uint32Array }, x: number, y: number): number =>
  x < 0 || y < 0 || x >= pic.w || y >= pic.h ? 0 : pic.data[y * pic.w + x]!;

/** Sideways places for the logo, the usual one first. */
const ASIDE = [0, -6, 6, -12, 12, -18, 18, -24, 24];
/** From here on a face counts as free: the hair or the rim of the helmet may touch the logo. */
const FREE = 0.9;

/** The usual arrangement, and what to try in odd windows until both faces are free. */
function* arrangements(ui: Ui): Generator<TitleLayout> {
  const large = ui.w >= sizeOf(ui, 'title-logo').w + 8;
  const names = large ? ['title-logo', 'title-logo-small'] : ['title-logo-small'];
  if (ui.portrait) for (const name of names) yield stacked(ui, name);
  /** `down`: rows by which the vampire goes lower. */
  function* moved(name: string, down: number): Generator<TitleLayout> {
    const at = beside(ui, name);
    const most = ui.w - sizeOf(ui, name).w - 2;
    const vampire = { ...at.vampire, y: at.vampire.y + down };
    for (const dx of ASIDE) {
      const x = Math.max(2, Math.min(most, at.logo.x + dx));
      yield { ...at, logo: { ...at.logo, x }, vampire };
    }
  }
  // his skates come down to the edge of the window, and over it only where nothing else helps
  for (const name of names) for (const down of [0, 4, 8]) yield* moved(name, down);
  for (const down of [16, 24, 32]) yield* moved('title-logo-small', down);
}

const known = new Map<string, TitleLayout>();

export function layoutTitle(ui: Ui): TitleLayout {
  const { top, right, bottom, left } = ui.safe;
  const loaded = ['title-logo', 'title-reaper', 'title-vampire'].map((n) => sizeOf(ui, n).w);
  const key = [ui.w, ui.h, top, right, bottom, left, ...loaded].join();
  let best = known.get(key);
  if (best) return best;
  let most = -1;
  for (const at of arrangements(ui)) {
    const seen = facesSeen(ui, at);
    if (seen > most) [best, most] = [at, seen];
    if (seen >= FREE) break;
  }
  if (known.size > 50) known.clear();
  known.set(key, best!);
  return best!;
}
