/**
 * Painted things that stand around: each has one kit and a drawing for every size, near and far.
 * They come as one picture and a list of places in it.
 */
import type { ImagePixels } from './pose';
import type { Upright } from './stage';
import { FAR_STEPS, makeKit, type Kit, type SpriteFrame } from './sprites';

/** How many different monsters sit in a crowd. */
export const FAN_KINDS = 12;

const THINGS = [
  'arch',
  'banner',
  'brazier-0',
  'brazier-1',
  'crooked-tree',
  'cross',
  'crypt',
  'firebowl',
  'floodlight',
  'gargoyle',
  'lantern',
  'pillar',
  'pumpkin',
  'statue',
  'stump',
  'tombstone',
  'torch',
  'tree',
] as const;

export type PropName = (typeof THINGS)[number] | `fan${number}-${'calm' | 'cheer'}`;

/** Every prop that the places of both sports ask for. */
export const PROP_NAMES: readonly PropName[] = [
  ...THINGS,
  ...Array.from(
    { length: FAN_KINDS },
    (_, kind) => [`fan${kind}-calm`, `fan${kind}-cheer`] as const,
  ),
].flat();

/** For each prop, where its sizes are, largest first: left, top, width, height. */
export type PropPlaces = Readonly<Record<string, readonly (readonly number[])[]>>;

export interface PropArt {
  readonly kit: Kit;
  readonly sizes: readonly SpriteFrame[];
}

export interface PropBox {
  get(name: PropName): PropArt;
}

/**
 * Cut the props out of their picture. Props stand on the middle of their lowest line. A picture and
 * a list that do not fit this version of the game, like old ones from a cache, are refused here:
 * later the match would stop at the first prop that is missing.
 */
export function cutProps(image: ImagePixels, places: PropPlaces): PropBox {
  const box = new Map<PropName, PropArt>();
  for (const name of PROP_NAMES) {
    const boxes = places[name] ?? [];
    const fits = boxes.every(
      ([left = 0, top = 0, width = 0, height = 0]) =>
        width > 0 && height > 0 && left + width <= image.width && top + height <= image.height,
    );
    if (boxes.length !== FAR_STEPS.length || !fits) throw new Error(`props: no usable ${name}`);
    const numbers = new Map<number, number>();
    const sizes = boxes.map((place): SpriteFrame => {
      const [left, top, width, height] = place as [number, number, number, number];
      const pixels = new Uint8Array(width * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const at = ((top + y) * image.width + left + x) * 4;
          if (image.data[at + 3]! < 128) continue;
          const rgb = (image.data[at]! << 16) | (image.data[at + 1]! << 8) | image.data[at + 2]!;
          if (!numbers.has(rgb)) numbers.set(rgb, numbers.size + 1);
          pixels[y * width + x] = numbers.get(rgb)!;
        }
      }
      return { width, height, footX: width >> 1, footY: height - 1, pixels };
    });
    box.set(name, { kit: makeKit([...numbers.keys()]), sizes });
  }
  return {
    get(name) {
      const art = box.get(name);
      if (!art) throw new Error(`props: no ${name}`);
      return art;
    },
  };
}

/** Stand a prop somewhere. */
export function stand(
  art: PropArt,
  u: number,
  w: number,
  extra: Partial<Pick<Upright, 'shadow' | 'bright' | 'lift'>> & { flip?: boolean } = {},
): Upright {
  const drawings = art.sizes.map((frame) => ({ frame, flip: extra.flip ?? false }));
  return {
    u,
    w,
    kit: art.kit,
    shadow: extra.shadow ?? 'body',
    ...(extra.bright === undefined ? {} : { bright: extra.bright }),
    ...(extra.lift === undefined ? {} : { lift: extra.lift }),
    drawing: (size) => drawings[size]!,
  };
}
