import { describe, expect, it } from 'vitest';
import { Floor } from './floor';
import { GroundView } from './groundView';
import { groundLevel, type GroundPicture } from './groundPicture';
import { GroundPainter } from './groundPaint';

const W = 480;
const H = 270;
const view = new GroundView({ width: W, height: H, nearScale: 12, tilt: 0.8, farRatio: 0.72 });
const GRASS = 0xff244949;
const BONE = 0xff92b6b6;

function floorOf(): Floor {
  const size = { across: 80, along: 140 };
  const levels = [
    groundLevel(size, 10.8, 7.8),
    groundLevel(size, 9.7, 6.3),
    groundLevel(size, 8.6, 4.9),
  ];
  for (const level of levels) level.texels.fill(1);
  const ground: GroundPicture = { u0: -40, w0: -10, levels };
  return new Floor(view, ground);
}

const lut = new Uint32Array(256).fill(GRASS);
const plain = new Uint32Array(256).fill(BONE);

const floor = floorOf();
const pixels = new Uint32Array(W * H);

function paintAt(camera: { u: number; w: number }, draw: (p: GroundPainter) => void): void {
  floor.draw(pixels, camera, lut);
  const painter = new GroundPainter(floor);
  painter.begin(pixels, camera);
  draw(painter);
}

/** Lines of the screen that show paint in one column. */
function paintedLines(x: number, colour = BONE): number[] {
  const rows: number[] = [];
  for (let y = 0; y < H; y++) if (pixels[y * W + x] === colour) rows.push(y);
  return rows;
}

describe('GroundPainter', () => {
  it('paints a line across the field where a player on that line stands', () => {
    const camera = { u: 0, w: 20 };
    paintAt(camera, (p) => p.across(35, 0.3, -26, 26, plain));
    const foot = floor.stand(0, 35, camera);
    expect(paintedLines(240)).toContain(foot.y);
    expect(pixels[foot.y * W + 240]).toBe(BONE);
  });

  it('never drops or flickers a yard line while the camera scrolls', () => {
    // Follow one line from the top of the picture to the bottom, one camera pixel at a time.
    let lastThickness = 0;
    let lastLine = -1;
    let seen = 0;
    for (let i = 0; i < 380; i++) {
      const camera = view.snap({ u: 0, w: 22 + i / 9.6 });
      paintAt(camera, (p) => p.across(60, 0.28, -26, 26, plain));
      const rows = paintedLines(240);
      const inside = view.rowOf(60 - camera.w);
      if (inside < 4 || inside > H - 5) continue;
      expect(rows.length, `camera step ${i}`).toBeGreaterThanOrEqual(1);
      expect(rows.length, `camera step ${i}`).toBeGreaterThanOrEqual(lastThickness);
      expect(rows.at(-1)! - rows[0]!).toBe(rows.length - 1);
      expect(rows.at(-1)!).toBeGreaterThanOrEqual(lastLine);
      lastThickness = rows.length;
      lastLine = rows.at(-1)!;
      seen++;
    }
    expect(seen).toBeGreaterThan(300);
    expect(lastThickness).toBe(3);
  });

  it('keeps even a hair-thin line one pixel thick, near and far', () => {
    for (const w of [21, 30, 45, 57]) {
      paintAt({ u: 0, w: 20 }, (p) => p.across(w, 0.01, -5, 5, plain));
      expect(paintedLines(240), `line at ${w}`).toHaveLength(1);
    }
    paintAt({ u: 0, w: 20 }, (p) => p.along(3, 0.01, 21, 58, plain));
    for (let y = 5; y < H - 12; y++) {
      const row = pixels.subarray(y * W, (y + 1) * W);
      expect(row.filter((c) => c === BONE).length, `line ${y}`).toBe(1);
    }
  });

  it('gives a sideline one width per screen line, whatever the camera does', () => {
    const widths = new Map<number, number>();
    for (let i = 0; i < 60; i++) {
      const camera = view.snap({ u: 8 + i / 12, w: 20 + i / 9.6 });
      paintAt(camera, (p) => p.along(26.65, 0.9, 0, 120, plain));
      for (const y of [10, 90, 180, 260]) {
        const row = pixels.subarray(y * W, (y + 1) * W);
        const width = row.filter((c) => c === BONE).length;
        if (width === 0) continue;
        if (row[W - 1] === BONE) continue;
        expect(width, `line ${y}, camera step ${i}`).toBe(widths.get(y) ?? width);
        widths.set(y, width);
      }
    }
    expect(widths.size).toBe(4);
    expect(widths.get(260)!).toBeGreaterThan(widths.get(10)!);
  });

  it('writes numbers that keep every stroke at every distance', () => {
    for (let w = 24; w < 56; w += 0.4) {
      paintAt({ u: 0, w: 20 }, (p) => p.text('30', 0, w, { width: 1.85, height: 1.8 }, plain));
      let left = W;
      let right = 0;
      let top = H;
      let bottom = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (pixels[y * W + x] !== BONE) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      expect(bottom - top + 1, `height at ${w}`).toBeGreaterThanOrEqual(9);
      expect(right - left + 1, `width at ${w}`).toBeGreaterThan(24);
      // A 3 has three bars: a column through its middle crosses paint exactly three times.
      const middle = Math.round(left + (right - left) * 0.2);
      let crossings = 0;
      for (let y = top - 1; y <= bottom; y++) {
        const above = pixels[y * W + middle] === BONE;
        const here = pixels[(y + 1) * W + middle] === BONE;
        if (!above && here) crossings++;
      }
      expect(crossings, `bars of the 3 at ${w}`).toBe(3);
    }
  });

  it('keeps the shape of a number while the camera pans', () => {
    const shape = (u: number): string => {
      paintAt(view.snap({ u, w: 20 }), (p) =>
        p.text('40', 2, 40, { width: 1.85, height: 1.8 }, plain),
      );
      const rows: string[] = [];
      for (let y = 0; y < H; y++) {
        const row = pixels.subarray(y * W, (y + 1) * W);
        const first = row.indexOf(BONE);
        if (first < 0) continue;
        rows.push(Array.from(row.subarray(first, first + 60), (c) => +(c === BONE)).join(''));
      }
      return rows.join('\n');
    };
    // Straight ahead, so no lean: the same drawing shifted by whole pixels.
    const base = shape(1.5);
    expect(base.split('\n').length).toBeGreaterThanOrEqual(9);
    for (const u of [1.6, 1.7, 1.85, 2, 2.1, 2.3]) expect(shape(u)).toBe(base);
  });

  describe('circles and emblems', () => {
    /** Painted pixels of the frame as offsets from the pixel that shows a ground point. */
    const shapeAround = (u: number, w: number, camera: { u: number; w: number }): Set<string> => {
      const centre = floor.stand(u, w, camera);
      const shape = new Set<string>();
      pixels.forEach((colour, at) => {
        if (colour !== BONE) return;
        shape.add(`${(at % W) - centre.x},${Math.floor(at / W) - centre.y}`);
      });
      return shape;
    };

    it('paints a circle through the ground points that lie on it', () => {
      const camera = { u: 2, w: 30 };
      paintAt(camera, (p) => p.circle(4, 42, 6, 0.4, plain));
      for (const [u, w] of [
        [10, 42],
        [-2, 42],
        [4, 48],
        [4, 36],
      ] as const) {
        const { x, y } = floor.stand(u, w, camera);
        const near = [-1, 0, 1].flatMap((dy) =>
          [-1, 0, 1].map((dx) => pixels[(y + dy) * W + x + dx]),
        );
        expect(near, `${u}, ${w}`).toContain(BONE);
      }
      const middle = floor.stand(4, 42, camera);
      expect(pixels[middle.y * W + middle.x]).toBe(GRASS);
    });

    it('keeps a circle rigid while the camera pans sideways', () => {
      const shapes = [0, 1, 2, 3, 4, 5].map((step) => {
        const camera = view.snap({ u: step / view.nearScale, w: 30 });
        paintAt(camera, (p) => p.circle(0, 42, 6, 0.4, plain));
        return [...shapeAround(0, 42, camera)].sort().join(' ');
      });
      // The circle is drawn from its own middle, so at most its place moves by a pixel.
      const sizes = shapes.map((shape) => shape.split(' ').length);
      expect(new Set(sizes).size).toBe(1);
      expect(sizes[0]).toBeGreaterThan(100);
    });

    it('closes the ring on every line, even where it is one pixel thin', () => {
      const camera = { u: 0, w: 30 };
      paintAt(camera, (p) => p.circle(0, 50, 5, 0.01, plain));
      const rows = new Map<number, number>();
      pixels.forEach((colour, at) => {
        if (colour === BONE) rows.set(Math.floor(at / W), (rows.get(Math.floor(at / W)) ?? 0) + 1);
      });
      const lines = [...rows.keys()].sort((a, b) => a - b);
      expect(lines.at(-1)! - lines[0]! + 1).toBe(lines.length);
      for (const count of rows.values()) expect(count).toBeGreaterThanOrEqual(2);
    });

    it('fills a spot, and only one half of it when asked', () => {
      const camera = { u: 0, w: 30 };
      const count = (half?: 'far' | 'near'): number => {
        paintAt(camera, (p) => p.spot(0, 45, 6, plain, half));
        return pixels.reduce((n, colour) => n + (colour === BONE ? 1 : 0), 0);
      };
      const whole = count();
      const near = count('near');
      expect(near).toBeGreaterThan(whole * 0.4);
      expect(near).toBeLessThan(whole * 0.65);
      const { y } = floor.stand(0, 45, camera);
      expect(paintedLines(240).every((line) => line >= y)).toBe(true);
      expect(near + count('far')).toBeGreaterThanOrEqual(whole);
    });

    it('paints a drawing the right way up and at its size on the ground', () => {
      const camera = { u: 0, w: 30 };
      const rows = [[{ from: 0, to: 2 }], [{ from: 0, to: 1 }]];
      paintAt(camera, (p) =>
        p.stencil({ rows, columns: 2 }, 0, 40, { width: 8, height: 6 }, plain),
      );
      const at = (u: number, w: number): number => {
        const { x, y } = floor.stand(u, w, camera);
        return pixels[y * W + x]!;
      };
      expect(at(-2, 44.5)).toBe(BONE);
      expect(at(2, 44.5)).toBe(BONE);
      expect(at(-2, 41)).toBe(BONE);
      expect(at(2, 41)).toBe(GRASS);
      expect(at(5, 44.5)).toBe(GRASS);
    });
  });
});
