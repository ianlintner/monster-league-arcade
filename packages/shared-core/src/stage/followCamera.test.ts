import { describe, expect, it } from 'vitest';
import { FollowCamera, NO_INSETS, type FollowSettings } from './followCamera';
import { randomSource } from './groundBrush';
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

  describe('holds on to the ball', () => {
    const wide = { ...NO_INSETS, top: 13, bottom: 16 };
    /** Windows as the players have them. Held sideways, a thumb lies over each lower corner. */
    const windows = {
      'on a laptop': { width: 480, height: 270, insets: wide },
      'on an upright phone': { width: 293, height: 633, insets: { ...wide, bottom: 190 } },
      'on a sideways phone': {
        width: 633,
        height: 293,
        insets: {
          ...wide,
          lowerLeft: { width: 114, height: 115 },
          lowerRight: { width: 131, height: 84 },
        },
      },
    };

    it.each(Object.entries(windows))('%s, wherever and however fast it goes', (_, window) => {
      const { width, height, insets } = window;
      const shape = { nearScale: 10, tilt: 0.84, farRatio: 0.72 };
      const lens = new GroundView({ width, height, ...shape });
      const camera = new FollowCamera(lens, { minU: -39, maxU: 39, minW: -8, maxW: 143 }, settings);
      camera.resize(lens, insets);
      const ball = { u: 0, w: 60, lift: 0 };
      camera.jumpTo(still(0, 60));
      const thumbs = [
        {
          from: 0,
          to: insets.lowerLeft?.width ?? 0,
          top: height - (insets.lowerLeft?.height ?? 0),
        },
        {
          from: width - (insets.lowerRight?.width ?? 0),
          to: width,
          top: height - (insets.lowerRight?.height ?? 0),
        },
      ];
      const random = randomSource(5);
      let goal = { u: 0, w: 60, lift: 0, speed: 0 };
      let fastest = 0;
      for (let frame = 0; frame < 60 * 60; frame++) {
        if (frame % 25 === 0) {
          const speed = 5 + random() ** 2 * 235;
          goal = { u: random() * 54 - 27, w: random() * 120, lift: random() * 9, speed };
        }
        const [du, dw] = [goal.u - ball.u, goal.w - ball.w];
        const step = Math.min(1, goal.speed / 60 / (Math.hypot(du, dw) || 1));
        Object.assign(ball, { u: ball.u + du * step, w: ball.w + dw * step });
        ball.lift += (goal.lift - ball.lift) * 0.1;
        fastest = Math.max(fastest, Math.hypot(du, dw) * step * 60);
        // The camera may look somewhere else, like downfield of a passer.
        camera.update({ ...still(ball.u * 0.7, ball.w + 5), vw: dw * step * 60 }, 1 / 60, ball);

        const { x, y, scale } = lens.project(ball.u, ball.w, camera.camera);
        const name = `frame ${frame}: ${x}, ${y}`;
        expect(x >= 7 && x < width - 7, name).toBe(true);
        expect(y < height - insets.bottom, name).toBe(true);
        expect(y - ball.lift * scale - 13 > insets.top, name).toBe(true);
        for (const thumb of thumbs) {
          expect(x + 7 > thumb.from && x - 7 < thumb.to && y >= thumb.top, name).toBe(false);
        }
      }
      expect(fastest).toBeGreaterThan(200);
    });

    it('without a jerk as it comes near a thumb', () => {
      const { width, height, insets } = windows['on a sideways phone'];
      const lens = new GroundView({ width, height, nearScale: 6, tilt: 0.5, farRatio: 0.72 });
      const rink = { minU: -56, maxU: 56, minW: -17, maxW: 246 };
      const camera = new FollowCamera(lens, rink, settings, insets);
      camera.jumpTo(still(0, 90));
      let last = camera.camera.w;
      let lifted = 0;
      for (let u = 0; u > -44; u -= 20 / 60) {
        const { w } = camera.update({ ...still(u, 90), vu: -20 }, 1 / 60);
        const moved = Math.abs(w - last) * lens.nearDepth;
        expect(moved, `puck at ${u}`).toBeLessThanOrEqual(4);
        lifted += moved;
        last = w;
      }
      expect(lifted).toBeGreaterThan(3);
    });

    it('above words that lie over the lower edge, and frames the picture as before', () => {
      const [free, camera] = [make(), make()];
      camera.keepAbove(25);
      expect(camera.jumpTo(still(0, 50))).toEqual(free.jumpTo(still(0, 50)));
      // somebody who drops far back while the camera looks downfield of him
      const passer = { u: 0, w: 50 };
      for (let frame = 0; frame < 120; frame++) {
        passer.w -= 8 / 60;
        camera.update(still(0, passer.w + 10), 1 / 60, passer);
        const { y } = view.project(passer.u, passer.w, camera.camera);
        expect(y, `frame ${frame}`).toBeLessThanOrEqual(269 - 25 - 8 + 1);
      }
    });

    it('also right after a cut', () => {
      const camera = make();
      const ball = { u: 20, w: 40 };
      const at = view.project(20, 40, camera.jumpTo(still(-10, 90), ball));
      expect(at.x).toBeLessThan(480 - 7);
      expect(at.y).toBeLessThan(270);
    });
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

describe('FollowCamera with the far end of the place always in the picture', () => {
  const wide = new GroundView({
    width: 456,
    height: 256,
    nearScale: 16,
    tilt: 1.15,
    farRatio: 0.069,
    horizon: 33,
  });
  const make = () => new FollowCamera(wide, bounds, { ...settings, last: 112 });
  const rowOf = (camera: FollowCamera, w: number) => wide.project(0, w, camera.camera).y;

  it('goes no further than the last point the action may rest at', () => {
    const camera = make();
    settle(camera, still(0, 60));
    expect(rowOf(camera, 60)).toBeCloseTo(0.66 * 255, -1);
    settle(camera, still(0, 140));
    expect(camera.focus.w).toBeGreaterThan(108);
    expect(camera.focus.w).toBeLessThanOrEqual(112);
  });

  it('backs away while the lower part is covered, and comes back without a jump', () => {
    const camera = make();
    settle(camera, still(0, 60));
    const near = rowOf(camera, 60);
    camera.raise({ line: 95, covered: 138 });
    let before = near;
    for (let i = 0; i < 120; i++) {
      camera.update(still(0, 60), 1 / 60);
      const row = rowOf(camera, 60);
      expect(Math.abs(row - before)).toBeLessThan(8);
      before = row;
    }
    expect(Math.abs(before - 95)).toBeLessThanOrEqual(1);
    camera.raise(null);
    settle(camera, still(0, 60), 120);
    expect(rowOf(camera, 60)).toBe(near);
  });

  it('may show what lies behind the near end under the cover', () => {
    const camera = make();
    camera.raise({ line: 95, covered: 138 });
    camera.jumpTo(still(0, 12));
    expect(rowOf(camera, 12)).toBeLessThanOrEqual(97);
    camera.raise(null);
    settle(camera, still(0, 12));
    expect(camera.camera.w).toBeGreaterThan(bounds.minW - 0.1);
  });

  it('never looks for the action above the horizon, however much is covered', () => {
    const camera = make();
    settle(camera, still(0, 60));
    camera.raise({ line: 12, covered: 250 });
    for (let i = 0; i < 120; i++) {
      const { u, w } = camera.update(still(0, 60), 1 / 60);
      expect(Number.isFinite(u) && Number.isFinite(w)).toBe(true);
    }
    camera.raise(null);
    settle(camera, still(0, 60));
    expect(rowOf(camera, 60)).toBeCloseTo(0.66 * 255, -1);
  });

  it('takes the new line at once when the picture gets another size', () => {
    const camera = make();
    settle(camera, still(0, 60));
    camera.raise({ line: 95, covered: 138 });
    camera.resize(wide);
    expect(Math.abs(rowOf(camera, 60) - 95)).toBeLessThanOrEqual(1);
  });
});
