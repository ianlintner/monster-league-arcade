/** Shared by the tests of the interface kit: window sizes, the painted pictures, a ready `Ui`. */
import { Art } from './art';
import type { Hands } from './device';
import { pickGrid } from './grid';
import type { Rect } from './surface';
import { makeUi, type Ui } from './ui';

export const KEYS: Hands = { device: 'keys', brand: 'other', player: 0 };
export const TOUCH: Hands = { device: 'touch', brand: 'other', player: 0 };
export const PAD: Hands = { device: 'pad', brand: 'xbox', player: 0 };

/** CSS width, CSS height, device pixel ratio. The first four are the ones reviews look at. */
export const WINDOWS: readonly (readonly [number, number, number])[] = [
  [1366, 768, 1],
  [1920, 1080, 1],
  [390, 844, 3],
  [844, 390, 3],
  [1280, 720, 1],
  [1536, 864, 1.25],
  [2560, 1440, 1],
  [3840, 2160, 2],
  [360, 640, 3],
  [640, 360, 3],
  [360, 800, 3],
  [412, 915, 2.625],
  [375, 667, 2],
  [667, 375, 2],
  [820, 1180, 2],
  [1024, 768, 1],
  // phones on their side below the bars of the browser, and the narrow outside of a folding one
  [640, 280, 3],
  [844, 340, 3],
  [280, 653, 3],
  // small windows on a desktop, where the first version did not fit
  [400, 650, 1],
  [560, 500, 2],
  [600, 600, 1],
  [360, 640, 1],
  // and sizes where only a look at thousands of windows found something
  [396, 756, 1],
  [420, 420, 1],
  [480, 420, 1],
  [900, 450, 1],
  [580, 480, 3],
  [360, 360, 1.1],
];

/** What browsers report: phones, desktops at every system scale, and pages zoomed in or out. */
const RATIOS = [
  ...[0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5],
  ...[1.75, 2, 2.25, 2.5, 2.625, 2.75, 3, 3.5, 4],
] as const;
/** The ones of phones. On its side a phone has 280 pixels left when its browser shows all bars. */
const PHONES: readonly number[] = [1.75, 2, 2.5, 2.625, 2.75, 3, 3.5, 4];

/**
 * Windows all over the range the kit promises, lying and upright, from square to 3.6 times as long
 * as wide: at least 360 pixels on each side, 280 on phones, and 240 real pixels on pages that are
 * zoomed out. Every picture size that comes out appears once.
 */
export function everyWindow(step = 4): (readonly [number, number, number])[] {
  const seen = new Map<string, readonly [number, number, number]>();
  for (const dpr of RATIOS) {
    const least = Math.max(PHONES.includes(dpr) ? 280 : 360, Math.ceil(240 / dpr));
    for (let short = least; short <= 2160; short += short < 800 ? step : step * 10)
      for (
        let long = short;
        long <= Math.min(5120, short * 3.6);
        long += short < 800 ? step * 5 : step * 30
      )
        for (const [w, h] of [
          [long, short],
          [short, long],
        ] as const) {
          const g = pickGrid(w, h, dpr);
          const key = `${g.w}x${g.h}@${g.css}`;
          if (!seen.has(key)) seen.set(key, [w, h, dpr]);
        }
  }
  return [...seen.values()];
}

/**
 * A hundred of them, spread evenly, for tests that draw. After a change to a layout look at
 * thousands once: `VITE_ALL_WINDOWS=1 npx vitest run everyWindow touch`.
 */
const ALL = Boolean(import.meta.env.VITE_ALL_WINDOWS);
export const SWEEP: readonly (readonly [number, number, number])[] = everyWindow(
  ALL ? 12 : 20,
).filter((_, i) => i % (ALL ? 5 : 71) === 0);
/** Milliseconds for a test over the sweep. */
export const SWEEP_TIME = ALL ? 600_000 : 20_000;

/**
 * Pictures are read straight from the disk: Vitest keeps the result of `import.meta.glob` from run
 * to run, so a picture that was just added would be missing. Typed by hand, because this package
 * has no Node types.
 */
interface Disk {
  readdirSync(folder: string): string[];
  readFileSync(file: string): Uint8Array;
}
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as Disk;
const here = decodeURIComponent(new URL(import.meta.url).pathname);
const FOLDER = `${here.slice(0, here.lastIndexOf('/packages/'))}/public/assets/ui16/`;

/** Bytes of every picture in public/assets/ui16, by name. */
export const PICTURES: ReadonlyMap<string, Uint8Array<ArrayBuffer>> = new Map(
  disk
    .readdirSync(FOLDER)
    .filter((file) => file.endsWith('.png'))
    .map((file) => [file.replace('.png', ''), new Uint8Array(disk.readFileSync(FOLDER + file))]),
);

export const testArt = (): Art =>
  new Art((name) => {
    const bytes = PICTURES.get(name);
    return bytes ? Promise.resolve(bytes) : Promise.reject(new Error(`no picture ${name}`));
  });

export function uiFor(
  size: readonly [number, number, number],
  art: Art,
  hands: Hands = KEYS,
  o: Parameters<typeof makeUi>[3] = {},
): Ui {
  return makeUi(pickGrid(...size), art, hands, o);
}

/** Run a drawing without the work of painting it: for tests that ask where things are. */
export function unseen<T>(ui: Ui, draw: () => T): T {
  let got: T;
  ui.s.clip({ x: 0, y: 0, w: 0, h: 0 }, () => (got = draw()));
  return got!;
}

/** True when two boxes share no pixel. */
export const apart = (a: Rect, b: Rect): boolean =>
  a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

/** True when `b` lies completely in `room`. */
export const within = (room: Rect, b: Rect): boolean =>
  b.x >= room.x && b.y >= room.y && b.x + b.w <= room.x + room.w && b.y + b.h <= room.y + room.h;

/** Phones get touch, everything else the keyboard. */
export const handsFor = ([w, h, dpr]: readonly [number, number, number]): Hands =>
  dpr >= 2 && Math.min(w, h) < 900 ? TOUCH : KEYS;

export const sizeName = ([w, h, dpr]: readonly [number, number, number]): string =>
  `${w}x${h}@${dpr}`;
