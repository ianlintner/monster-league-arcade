import { describe, expect, it } from 'vitest';
import { SHADOW_TABLE, colourTable, tableIndex, toPicture } from './colour9';
import { randomSource } from './groundBrush';
import { Picture } from './picture';
import type { SpriteFrame } from './sprites';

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
    // the rest has burned down, but the ring is still a ring
    const spent = bands(picture, -1, 0).filter((colour) => colour !== ICE && colour !== EDGE);
    expect(spent).toHaveLength(1);
  });
});

describe('shadows and light, against the plain way to do it', () => {
  const [width, height] = [61, 43];
  const random = randomSource(7);
  const pick = (below: number): number => Math.floor(random() * below);
  /** Ground with many colours, so that no wrong pixel gets lost. */
  const ground = (): Picture => {
    const picture = new Picture(width, height);
    for (let i = 0; i < picture.pixels.length; i++) picture.pixels[i] = toPicture(pick(0x1000000));
    return picture;
  };
  const body = (): SpriteFrame => {
    const [w, h] = [5 + pick(20), 8 + pick(24)];
    const pixels = Uint8Array.from({ length: w * h }, () => (random() < 0.6 ? 1 : 0));
    return { width: w, height: h, footX: pick(w), footY: h - 1 - pick(3), pixels };
  };

  it('lays the outline of a body on the ground, wherever it stands', () => {
    for (let round = 0; round < 60; round++) {
      const picture = ground();
      const bodies = Array.from({ length: 3 }, () => ({
        frame: body(),
        x: pick(90) - 15,
        y: pick(70) - 10,
        flip: random() < 0.5,
      }));
      const dark = new Set<number>();
      const mark = (x: number, y: number): void => {
        if (x >= 0 && y >= 0 && x < width && y < height) dark.add(y * width + x);
      };
      for (const { frame, x, y, flip } of bodies) {
        const reach = Math.max(3, Math.round(frame.width * 0.4));
        const deep = Math.max(1, Math.round(reach * 0.34));
        for (let dy = -deep; dy <= deep; dy++) {
          const half = Math.round(reach * Math.sqrt(1 - (dy / (deep + 0.5)) ** 2));
          for (let dx = -half; dx <= half; dx++) mark(x + 1 + dx, y + dy);
        }
        for (let row = 0; row <= frame.footY; row++) {
          for (let column = 0; column < frame.width; column++) {
            if (!frame.pixels[row * frame.width + column]) continue;
            const above = frame.footY - row;
            const aside = flip ? frame.footX - column : column - frame.footX;
            mark(x + aside + Math.round(above * 0.4), y - Math.round(above * 0.1));
          }
        }
      }
      const wanted = picture.pixels.map((colour, at) =>
        dark.has(at) ? SHADOW_TABLE[tableIndex(colour)]! : colour,
      );
      for (const { frame, x, y, flip } of bodies) picture.castShadow(frame, x, y, flip);
      picture.settleShadows();
      expect(picture.pixels).toEqual(wanted);
      // every shadow falls once
      picture.settleShadows();
      expect(picture.pixels).toEqual(wanted);
    }
  });

  it('lays light over the picture, and nothing outside of it', () => {
    const tables = [
      colourTable((r, g, b) => [r + 2, g + 1, b]),
      colourTable((r, g, b) => [r + 4, g + 3, b + 1]),
    ];
    for (let round = 0; round < 40; round++) {
      const picture = ground();
      const shape = { left: -9, top: -4, width: 23, height: 17, marks: new Uint8Array(23 * 17) };
      for (let i = 0; i < shape.marks.length; i++) shape.marks[i] = pick(3);
      const [x, y] = [pick(80) - 10, pick(60) - 10];
      const wanted = picture.pixels.map((colour, at) => {
        const column = (at % width) - x + 9;
        const row = Math.floor(at / width) - y + 4;
        const inside = column >= 0 && row >= 0 && column < 23 && row < 17;
        const mark = inside ? shape.marks[row * 23 + column]! : 0;
        return mark ? tables[mark - 1]![tableIndex(colour)]! : colour;
      });
      picture.light(shape, x, y, tables);
      expect(picture.pixels).toEqual(wanted);
    }
  });
});
