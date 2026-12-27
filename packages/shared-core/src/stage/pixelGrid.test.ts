import { describe, expect, it } from 'vitest';
import { SHORT_SIDE, fitPixelGrid, windowToPicture } from './pixelGrid';

/** Device pixel ratios seen on real screens, browser zoom included. */
const RATIOS = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.25, 2.625, 3, 3.5, 4];

describe('fitPixelGrid', () => {
  it.each([
    // css width, css height, dpr -> device pixels per game pixel, picture size
    [1366, 768, 1, 3, 456, 256],
    [1920, 1080, 1, 4, 480, 270],
    [1280, 720, 1, 3, 427, 240],
    [2560, 1440, 1, 5, 512, 288],
    [3840, 2160, 1, 8, 480, 270],
    [844, 390, 3, 4, 633, 293],
    [390, 844, 3, 4, 293, 633],
  ])('fits %i x %i at %s to %i device pixels per game pixel', (w, h, dpr, scale, pw, ph) => {
    const grid = fitPixelGrid(w, h, dpr);
    expect(grid.scale).toBe(scale);
    expect([grid.width, grid.height]).toEqual([pw, ph]);
    expect(grid.portrait).toBe(h > w);
  });

  it('is a whole number of device pixels, covers the window and never hangs over by a full pixel', () => {
    for (const dpr of RATIOS) {
      for (let w = 200; w <= 2600; w += 37) {
        for (let h = 200; h <= 1600; h += 41) {
          const grid = fitPixelGrid(w, h, dpr);
          const name = `${w}x${h}@${dpr}`;
          expect(Number.isInteger(grid.scale) && grid.scale >= 1, name).toBe(true);
          for (const [css, lines] of [
            [w, grid.width],
            [h, grid.height],
          ] as const) {
            const over = lines * grid.scale - css * dpr;
            expect(over, name).toBeGreaterThan(-0.51);
            expect(over, name).toBeLessThan(grid.scale);
          }
          expect(grid.cssWidth * dpr, name).toBeCloseTo(grid.width * grid.scale, 6);
          expect(grid.cssHeight * dpr, name).toBeCloseTo(grid.height * grid.scale, 6);
        }
      }
    }
  });

  it('keeps the short side between 240 and 320 wherever a whole number allows it', () => {
    for (let short = 240; short <= 4400; short++) {
      const grid = fitPixelGrid(short * 2, short, 1);
      const possible = Array.from({ length: 20 }, (_, i) => Math.ceil(short / (i + 1))).some(
        (lines) => lines >= SHORT_SIDE.min && lines <= SHORT_SIDE.max,
      );
      if (possible) {
        expect(grid.height, `${short} device lines`).toBeGreaterThanOrEqual(SHORT_SIDE.min);
        expect(grid.height, `${short} device lines`).toBeLessThanOrEqual(SHORT_SIDE.max);
      } else {
        // Only small windows fall between two whole numbers; they get the nearest one.
        expect(short < 480 || (short > 640 && short < 720), `${short} device lines`).toBe(true);
        expect(grid.height).toBeGreaterThan(190);
        expect(grid.height).toBeLessThan(400);
      }
    }
  });

  it('survives a hidden window and a nonsense ratio', () => {
    expect(fitPixelGrid(0, 0, 1)).toMatchObject({ scale: 1, width: 1, height: 1 });
    expect(fitPixelGrid(1920, 1080, Number.NaN).scale).toBe(4);
    expect(fitPixelGrid(1920, 1080, 0).scale).toBe(4);
  });
});

describe('windowToPicture', () => {
  it('maps a pointer to the game pixel under it', () => {
    const grid = fitPixelGrid(844, 390, 3);
    expect(windowToPicture(grid, 0, 0)).toEqual({ x: 0, y: 0 });
    // 4 device pixels per game pixel at a ratio of 3: a game pixel is 1.33 css pixels.
    expect(windowToPicture(grid, 100, 50)).toEqual({ x: 75, y: 37 });
  });
});
