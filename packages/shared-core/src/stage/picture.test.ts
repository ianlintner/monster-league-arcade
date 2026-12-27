import { describe, expect, it } from 'vitest';
import { toPicture } from './colour9';
import { Picture } from './picture';

const CYAN = toPicture(0x24ffff);
const CORE = toPicture(0xb6ffff);
const EDGE = toPicture(0x002449);
const ICE = toPicture(0xb6dbff);

function ringed(share?: number): Picture {
  const picture = new Picture(80, 40);
  picture.pixels.fill(ICE);
  picture.ring(40, 20, 25, CYAN, EDGE, share);
  return picture;
}

/** The colours met on the way from the middle of the ring out, each named once per stretch. */
function bands({ pixels, width }: Picture, dx: number, dy: number): number[] {
  const met: number[] = [];
  for (let far = 0; far < 32; far++) {
    const colour = pixels[(20 + dy * far) * width + 40 + dx * far];
    if (colour !== undefined && colour !== met.at(-1)) met.push(colour);
  }
  return met;
}

describe('a ring on the ground', () => {
  it('glows: a light core between two lines of its colour, with a dark edge outside', () => {
    const picture = ringed();
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      expect(bands(picture, dx, dy).slice(0, 6), `${dx},${dy}`).toEqual([
        ICE,
        CYAN,
        CORE,
        CYAN,
        EDGE,
        ICE,
      ]);
    }
  });

  it('is lit only as far as its share, clockwise from the far side', () => {
    const picture = ringed(0.5);
    expect(bands(picture, 1, 0)).toContain(CORE);
    expect(bands(picture, -1, 0)).not.toContain(CORE);
    expect(bands(picture, -1, 0)).not.toContain(CYAN);
    expect(bands(picture, -1, 0)).toContain(EDGE);
  });
});
