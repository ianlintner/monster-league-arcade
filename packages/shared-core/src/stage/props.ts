/**
 * Painted things that stand around: each has one kit and a drawing for each of the four sizes.
 * They come as one picture and a list of places in it.
 */
import type { Upright } from './stage';
import { makeKit, type Kit, type SpriteFrame } from './sprites';
import type { ImagePixels } from './standIns';

/** For each prop, where its four sizes are: left, top, width, height. */
export type PropPlaces = Readonly<Record<string, readonly (readonly number[])[]>>;

export interface PropArt {
  readonly kit: Kit;
  readonly sizes: readonly SpriteFrame[];
}

export type PropBox = ReadonlyMap<string, PropArt>;

/** Cut all props out of their picture. Props stand on the middle of their lowest line. */
export function cutProps(image: ImagePixels, places: PropPlaces): PropBox {
  const box = new Map<string, PropArt>();
  for (const [name, boxes] of Object.entries(places)) {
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
  return box;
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
