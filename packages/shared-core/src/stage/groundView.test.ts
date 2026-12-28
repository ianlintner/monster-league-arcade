import { describe, expect, it } from 'vitest';
import { GroundView, viewFrom } from './groundView';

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

describe('GroundView with a horizon in the picture', () => {
  /** The football view: side lines as in a steep view, but the far end of the field stays in sight. */
  const wide = new GroundView({
    width: 456,
    height: 256,
    nearScale: 16,
    tilt: 1.15,
    farRatio: 0.069,
    horizon: 33,
  });
  const at = { u: 2, w: 30 };

  it('keeps the side lines straight: the scale still runs evenly over the whole picture', () => {
    expect(wide.scale[0]).toBeCloseTo(16 * 0.069, 9);
    expect(wide.scale[255]).toBeCloseTo(16, 9);
    expect(wide.scale[100]! - wide.scale[99]!).toBeCloseTo(wide.scale[20]! - wide.scale[19]!, 9);
  });

  it('shows ground only below the horizon, however far away it is', () => {
    expect(wide.top).toBe(34);
    expect(wide.ahead[33]).toBe(Infinity);
    expect(wide.ahead[0]).toBe(Infinity);
    expect(wide.depthScaleAt(20)).toBe(0);
    expect(wide.ahead[34]).toBeGreaterThan(1000);
    // a hundred yards ahead is still below it, and nothing ahead is ever above it
    expect(wide.rowOf(100)).toBeGreaterThan(50);
    expect(wide.rowOf(1e9)).toBeGreaterThanOrEqual(33);
  });

  it('puts far lines ever closer together, near ones as deep as the tilt says', () => {
    const lines = [0, 5, 10, 20, 40, 80].map((ahead) => wide.rowOf(ahead));
    expect(lines[0]).toBeCloseTo(255, 9);
    for (let i = 1; i < lines.length; i++) expect(lines[i]).toBeLessThan(lines[i - 1]!);
    expect(wide.depthScaleAt(255)).toBeCloseTo(16 * 1.15, 9);
    expect(wide.depthScaleAt(60)).toBeLessThan(0.4);
  });

  it('still goes from the world to the screen and back to the same pixel', () => {
    for (let y = wide.top; y < wide.height; y++) {
      const ground = wide.unproject(101, y, at);
      const back = wide.project(ground.u, ground.w, at);
      expect([back.x, back.y]).toEqual([101, y]);
    }
  });

  it('has no horizon in the picture when none is asked for', () => {
    expect(view.top).toBe(0);
    expect(view.ahead[0]).toBeLessThan(Infinity);
  });
});

describe('viewFrom', () => {
  it('makes the view that shows what was asked for', () => {
    const sight = { width: 456, height: 256, rest: 182, scale: 12, meet: -19, horizon: 33 };
    const seen = viewFrom({ ...sight, distance: 18 });
    expect(seen.scaleAt(182)).toBeCloseTo(12, 9);
    expect(seen.scaleAt(-19)).toBeCloseTo(0, 9);
    const behind = seen.aheadOf(182);
    // half of the way up to the horizon is as far beyond the action as the eye is behind it
    expect(seen.rowOf(behind + 18)).toBeCloseTo((182 + 33) / 2, 9);
    expect(seen.aheadOf(33)).toBe(Infinity);
  });
});
