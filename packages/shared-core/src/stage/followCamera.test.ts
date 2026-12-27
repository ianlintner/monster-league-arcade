import { describe, expect, it } from 'vitest';
import { FollowCamera, type FollowSettings } from './followCamera';
import { GroundView } from './groundView';

const view = new GroundView({ width: 480, height: 270, nearScale: 12, tilt: 0.8, farRatio: 0.72 });
const settings: FollowSettings = {
  anchor: 0.66,
  lookAhead: 0.5,
  maxLead: { u: 4, w: 6 },
  slack: { u: 1, w: 0.75 },
  stiffness: 7,
  softness: 3,
};
/** Ground that may be seen: the field with its surroundings. */
const bounds = { minU: -34, maxU: 34, minW: -8, maxW: 136 };
const make = () => new FollowCamera(view, bounds, settings);
const still = (u: number, w: number) => ({ u, w, vu: 0, vw: 0 });

function settle(camera: FollowCamera, target: Parameters<FollowCamera['update']>[0], frames = 400) {
  for (let i = 0; i < frames; i++) camera.update(target, 1 / 60);
  return camera.camera;
}

describe('FollowCamera', () => {
  it('rests with the ball on the anchor line, with more field ahead than behind', () => {
    const camera = make();
    camera.jumpTo(still(0, 50));
    const at = view.project(0, 50, camera.camera);
    expect(at.x).toBe(240);
    expect(Math.abs(at.y - 0.66 * 269)).toBeLessThanOrEqual(1);
  });

  it('only ever moves by whole pixels of the bottom line', () => {
    const camera = make();
    camera.jumpTo(still(0, 40));
    for (let i = 0; i < 240; i++) {
      const c = camera.update({ u: i * 0.05, w: 40 + i * 0.11, vu: 3, vw: 6.6 }, 1 / 60);
      expect(c.u * 12).toBeCloseTo(Math.round(c.u * 12), 6);
      expect(c.w * 9.6).toBeCloseTo(Math.round(c.w * 9.6), 6);
    }
  });

  it('looks ahead of a moving ball, up to a limit', () => {
    const calm = settle(make(), still(0, 50));
    const running = settle(make(), { u: 0, w: 50, vu: 0, vw: 8 });
    const flying = settle(make(), { u: 0, w: 50, vu: 0, vw: 90 });
    expect(running.w - calm.w).toBeGreaterThan(3);
    expect(running.w - calm.w).toBeLessThan(4.5);
    expect(flying.w - calm.w).toBeGreaterThan(5);
    // The lead stops at 6 yards; both cameras are rounded to a whole pixel (0.1 yard).
    expect(flying.w - calm.w).toBeLessThanOrEqual(6.11);
    expect(settle(make(), { u: 0, w: 50, vu: -20, vw: 0 }).u).toBeLessThan(-2.5);
  });

  it('does not twitch when the ball only shuffles inside the slack', () => {
    const camera = make();
    settle(camera, still(0, 50));
    const before = camera.camera;
    for (let i = 0; i < 120; i++) {
      camera.update(still(Math.sin(i / 5) * 0.4, 50 + Math.cos(i / 7) * 0.3), 1 / 60);
    }
    expect(camera.camera).toEqual(before);
  });

  it('eases in without overshooting', () => {
    const camera = make();
    camera.jumpTo(still(0, 30));
    let last = camera.camera.w;
    for (let i = 0; i < 300; i++) {
      const now = camera.update(still(0, 60), 1 / 60).w;
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    expect(last).toBeCloseTo(settle(make(), still(0, 60)).w, 1);
  });

  it('never shows ground outside the limits and slows down before it reaches them', () => {
    const top = view.ahead[0]!;
    for (const [u, w] of [
      [26, 119],
      [-26, 119],
      [26, 0],
      [-26, -5],
      [0, 60],
    ] as const) {
      const c = settle(make(), { u, w, vu: Math.sign(u) * 9, vw: w > 60 ? 9 : -9 });
      expect(c.w, `bottom at ${u}/${w}`).toBeGreaterThanOrEqual(bounds.minW - 0.06);
      expect(c.w + top, `top at ${u}/${w}`).toBeLessThanOrEqual(bounds.maxW + 0.06);
      const half = 240 / view.scale[Math.round(0.66 * 269)]!;
      expect(Math.abs(c.u) + half, `side at ${u}/${w}`).toBeLessThanOrEqual(bounds.maxU + 0.06);
    }
    // Soft: one more yard to the side near the limit moves the camera by less than a yard.
    const near = settle(make(), still(11, 60)).u - settle(make(), still(10, 60)).u;
    const free = settle(make(), still(3, 60)).u - settle(make(), still(2, 60)).u;
    expect(free).toBeCloseTo(1, 1);
    expect(near).toBeLessThan(0.8);
    expect(near).toBeGreaterThan(0);
  });

  it('keeps the ball above the touch controls, also at the near end of the field', () => {
    const portrait = new GroundView({
      width: 293,
      height: 633,
      nearScale: 8.6,
      tilt: 1,
      farRatio: 0.72,
    });
    const insets = { top: 13, bottom: 190, left: 0, right: 0 };
    const camera = new FollowCamera(portrait, bounds, settings, insets);
    for (const w of [0, 5, 12, 30]) {
      const { y } = portrait.project(0, w, settle(camera, still(0, w)));
      expect(y, `ball at ${w}`).toBeLessThan(633 - 190 - 10);
    }
    // What lies in the free part still ends at the limit.
    const lowest = portrait.unproject(146, 633 - 191, settle(camera, still(0, -8)));
    expect(lowest.w).toBeGreaterThanOrEqual(bounds.minW - 0.2);
  });

  it('centres when the picture is wider than the ground', () => {
    const wide = new GroundView({
      width: 900,
      height: 270,
      nearScale: 12,
      tilt: 0.8,
      farRatio: 0.72,
    });
    const camera = new FollowCamera(wide, bounds, settings);
    expect(settle(camera, still(20, 60)).u).toBeCloseTo(0, 1);
  });

  it('keeps looking at the same spot when the window changes', () => {
    const camera = make();
    settle(camera, still(6, 70));
    const portrait = new GroundView({
      width: 293,
      height: 633,
      nearScale: 10,
      tilt: 1,
      farRatio: 0.72,
    });
    camera.resize(portrait, { top: 34, bottom: 147, left: 0, right: 0 });
    const at = portrait.project(6, 70, camera.camera);
    // The anchor is measured inside the part of the picture that nothing covers.
    expect(Math.abs(at.y - (34 + 0.66 * (633 - 34 - 147)))).toBeLessThan(12);
    expect(Math.abs(at.x - 146)).toBeLessThan(40);
  });

  it('gives the same result at 30, 60 and 144 frames a second', () => {
    const run = (fps: number): number => {
      const camera = make();
      camera.jumpTo(still(0, 30));
      for (let i = 0; i < fps; i++) camera.update(still(5, 55), 1 / fps);
      return camera.camera.w;
    };
    expect(Math.abs(run(30) - run(144))).toBeLessThan(0.25);
    expect(Math.abs(run(60) - run(144))).toBeLessThan(0.25);
  });
});
