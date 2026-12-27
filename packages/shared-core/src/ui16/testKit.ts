/** Shared by the tests of the interface kit: window sizes, the painted pictures, a ready `Ui`. */
import { Art } from './art';
import type { Hands } from './device';
import { pickGrid } from './grid';
import { makeUi, type Ui } from './ui';

export const KEYS: Hands = { device: 'keys', brand: 'other', player: 0 };
export const TOUCH: Hands = { device: 'touch', brand: 'other', player: 0 };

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
];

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
  calm = false,
): Ui {
  return makeUi(pickGrid(...size), art, hands, { calm });
}

/** Phones get touch, everything else the keyboard. */
export const handsFor = ([w, h, dpr]: readonly [number, number, number]): Hands =>
  dpr >= 2 && Math.min(w, h) < 900 ? TOUCH : KEYS;

export const sizeName = ([w, h, dpr]: readonly [number, number, number]): string =>
  `${w}x${h}@${dpr}`;
