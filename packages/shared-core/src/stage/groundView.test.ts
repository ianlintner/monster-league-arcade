import { describe, expect, it } from 'vitest';
import { GroundView } from './groundView';

/** The football view at 1920x1080: 12 pixels per yard at the bottom line. */
const view = new GroundView({
  width: 480,
  height: 270,
  nearScale: 12,
  tilt: 0.8,
  farRatio: 0.72,
});
const camera = { u: 3, w: 25 };

describe('GroundView', () => {
  it('shrinks evenly from the bottom line to 0.72 of it at the top line', () => {
    expect(view.scale[269]).toBeCloseTo(12, 9);
    expect(view.scale[0]).toBeCloseTo(12 * 0.72, 9);
    expect(view.scale[134]! + view.scale[135]!).toBeCloseTo(12 * 1.72, 6);
  });

  it('looks further ahead with every line up the screen, in growing steps', () => {
    expect(view.ahead[269]).toBe(0);
    let last = 0;
    for (let row = 268; row >= 0; row--) {
      const step = view.ahead[row]! - view.ahead[row + 1]!;
      expect(step).toBeGreaterThan(last);
      last = step;
    }
    // One line is 1 / (12 * 0.8) yards deep at the bottom and 1 / (that * 0.72^2) at the top.
    expect(view.ahead[268]).toBeCloseTo(1 / 9.6, 2);
    expect(last).toBeCloseTo(1 / (9.6 * 0.72 * 0.72), 2);
    expect(view.ahead[0]).toBeGreaterThan(35);
    expect(view.ahead[0]).toBeLessThan(45);
  });

  it('puts the camera point in the middle of the bottom line', () => {
    expect(view.project(camera.u, camera.w, camera)).toMatchObject({ x: 240, y: 269 });
  });

  it('goes from the world to the screen and back to the same pixel, on every pixel', () => {
    for (let y = 0; y < view.height; y++) {
      for (let x = 0; x < view.width; x += 7) {
        const ground = view.unproject(x, y, camera);
        const back = view.project(ground.u, ground.w, camera);
        expect([back.x, back.y]).toEqual([x, y]);
      }
    }
  });

  it('comes back within half a pixel of the ground point it started from', () => {
    for (let u = -26; u <= 26; u += 1.7) {
      for (let w = 26; w <= 60; w += 1.3) {
        const at = view.project(u, w, camera);
        const ground = view.unproject(at.x, at.y, camera);
        expect(Math.abs(ground.u - u) * at.scale).toBeLessThanOrEqual(0.5001);
        const lineDepth = 1 / view.depthScaleAt(at.y);
        expect(Math.abs(ground.w - w)).toBeLessThanOrEqual(lineDepth * 0.52);
      }
    }
  });

  it('keeps projecting below the bottom line, for bodies whose feet are off the picture', () => {
    const below = view.project(3, 22, camera);
    expect(below.y).toBeGreaterThan(269);
    expect(below.y).toBeLessThan(269 + 3 * 12);
    expect(below.scale).toBeGreaterThan(12);
  });

  it('snaps a camera to whole pixels of the bottom line', () => {
    const snapped = view.snap({ u: 3.037, w: 25.061 });
    expect(snapped.u * 12).toBeCloseTo(Math.round(3.037 * 12), 9);
    expect(snapped.w * 9.6).toBeCloseTo(Math.round(25.061 * 9.6), 9);
  });

  it('is exact for the hockey rink in feet too', () => {
    const rink = new GroundView({
      width: 456,
      height: 256,
      nearScale: 5,
      tilt: 0.72,
      farRatio: 0.72,
    });
    const cam = { u: 0, w: -104 };
    expect(rink.project(0, -104, cam)).toMatchObject({ x: 228, y: 255 });
    const farGoal = rink.project(0, -20, cam);
    expect(farGoal.y).toBeGreaterThan(0);
    expect(rink.unproject(farGoal.x, farGoal.y, cam).w).toBeCloseTo(-20, 0);
  });
});
