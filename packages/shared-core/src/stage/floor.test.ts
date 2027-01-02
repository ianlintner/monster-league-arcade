import { describe, expect, it } from 'vitest';
import { Floor } from './floor';
import { GroundView } from './groundView';
import { groundLevel, texelAt, type GroundPicture } from './groundPicture';

const W = 480;
const H = 270;
const view = new GroundView({ width: W, height: H, nearScale: 12, tilt: 0.8, farRatio: 0.72 });

/** A 80 x 140 yard ground in three detail levels, every texel colour 1. */
function plainGround(): GroundPicture {
  const size = { across: 80, along: 140 };
  return {
    u0: -40,
    w0: -10,
    levels: [
      groundLevel(size, 10.8, 7.8),
      groundLevel(size, 9.7, 6.3),
      groundLevel(size, 8.6, 4.9),
    ].map((level) => {
      level.texels.fill(1);
      return level;
    }),
  };
}

/** Paint the one ground pixel under a standing player, in every detail level. */
function mark(ground: GroundPicture, u: number, w: number, colour: number): void {
  ground.levels.forEach((level, i) => {
    const at = texelAt(ground, i, u, w);
    level.texels[at.row * level.width + at.column] = colour;
  });
}

const lut = new Uint32Array(256);
lut[0] = 0xff000000;
lut[1] = 0xff244949;
lut[2] = 0xffffffff;

describe('Floor', () => {
  it('fills every pixel from the ground picture, line by line', () => {
    const floor = new Floor(view, plainGround());
    const pixels = new Uint32Array(W * H);
    floor.draw(pixels, { u: 0, w: 20 }, lut);
    expect(pixels.every((p) => p === lut[1])).toBe(true);
  });

  it('uses finer detail near the camera and coarser detail far away, without gaps', () => {
    const floor = new Floor(view, plainGround());
    expect(floor.levelOfLine(H - 1)).toBe(0);
    expect(floor.levelOfLine(0)).toBe(2);
    for (let y = 1; y < H; y++) {
      expect(floor.levelOfLine(y - 1) - floor.levelOfLine(y)).toBeGreaterThanOrEqual(0);
    }
    // No ground pixel may fall between two screen pixels: that is what makes far grass shimmer.
    const ground = plainGround();
    for (let y = 0; y < H; y++) {
      const level = ground.levels[floor.levelOfLine(y)]!;
      expect(level.perU / view.scale[y]!).toBeLessThanOrEqual(1.001);
      expect(level.perW / view.depthScaleAt(y)).toBeLessThanOrEqual(1.001);
    }
  });

  it('keeps a standing foot on the same ground pixel while the camera moves', () => {
    // Real players: on and off the grid, near, in the middle and far away.
    const players = [
      { u: 0, w: 32.5 },
      { u: -7.31, w: 30.07 },
      { u: 11.93, w: 36.62 },
      { u: 4.4, w: 44.44 },
      { u: -15.27, w: 51.9 },
      { u: 17.77, w: 55.01 },
    ];
    let checked = 0;
    for (const player of players) {
      const ground = plainGround();
      mark(ground, player.u, player.w, 2);
      const floor = new Floor(view, ground);
      const pixels = new Uint32Array(W * H);
      for (let step = 0; step < 90; step++) {
        // A diagonal pan of a third of a pixel per frame, then a hard cut now and then.
        const camera = view.snap({
          u: -4 + step * 0.03 + (step % 30 === 0 ? 2 : 0),
          w: 18 + step * 0.04,
        });
        const foot = floor.stand(player.u, player.w, camera);
        if (foot.x < 0 || foot.x >= W || foot.y < 0 || foot.y >= H) continue;
        floor.draw(pixels, camera, lut);
        expect(
          pixels[foot.y * W + foot.x],
          `player ${player.u}/${player.w}, camera step ${step}, pixel ${foot.x},${foot.y}`,
        ).toBe(lut[2]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(400);
  });

  it('never moves a foot more than one pixel away from its exact place', () => {
    const floor = new Floor(view, plainGround());
    for (let i = 0; i < 400; i++) {
      const camera = view.snap({ u: Math.sin(i) * 6, w: 20 + (i % 37) * 0.31 });
      const u = Math.cos(i * 1.7) * 18;
      const w = camera.w + 1 + (i % 34);
      const exact = view.project(u, w, camera);
      const foot = floor.stand(u, w, camera);
      expect(Math.abs(foot.x - exact.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(foot.y - exact.y)).toBeLessThanOrEqual(1);
    }
  });

  it('shows the void colour outside the ground picture', () => {
    const floor = new Floor(view, plainGround());
    const pixels = new Uint32Array(W * H);
    floor.draw(pixels, { u: 34, w: 20 }, lut);
    expect(pixels[(H - 1) * W + 10]).toBe(lut[1]);
    expect(pixels[(H - 1) * W + W - 1]).toBe(lut[0]);
    floor.draw(pixels, { u: 0, w: -20 }, lut);
    expect(pixels[(H - 1) * W + 10]).toBe(lut[0]);
    floor.draw(pixels, { u: 0, w: 110 }, lut);
    expect(pixels[10]).toBe(lut[0]);
  });

  it('can re-draw part of a line with other colours: how paint sits in the grass', () => {
    const floor = new Floor(view, plainGround());
    const camera = { u: 0, w: 20 };
    const pixels = new Uint32Array(W * H);
    floor.draw(pixels, camera, lut);
    const paint = new Uint32Array(256).fill(0xffdbdbdb);
    floor.span(pixels, 200, 100, 140, camera, paint);
    floor.span(pixels, 201, -50, 20, camera, paint);
    floor.span(pixels, 400, 0, 20, camera, paint);
    expect(pixels[200 * W + 99]).toBe(lut[1]);
    expect(pixels[200 * W + 100]).toBe(0xffdbdbdb);
    expect(pixels[200 * W + 139]).toBe(0xffdbdbdb);
    expect(pixels[200 * W + 140]).toBe(lut[1]);
    expect(pixels[201 * W + 19]).toBe(0xffdbdbdb);
    expect(pixels[201 * W + 20]).toBe(lut[1]);
  });

  it('has the ground ready before it comes into view, as far as there is time', () => {
    const lazy = (): { ground: GroundPicture; drawn: Set<string> } => {
      const drawn = new Set<string>();
      const plain = plainGround();
      const levels = plain.levels.map((level, i) => ({
        ...level,
        need: (row: number) => {
          expect(row).toBeGreaterThanOrEqual(0);
          expect(row).toBeLessThan(level.height);
          const before = drawn.size;
          return drawn.add(`${i}/${row}`).size > before;
        },
      }));
      return { ground: { ...plain, levels }, drawn };
    };
    const pixels = new Uint32Array(W * H);
    const { ground, drawn } = lazy();
    const floor = new Floor(view, ground);
    floor.draw(pixels, { u: 0, w: 10 }, lut);
    floor.prepare({ u: 0, w: 10 }, 20, () => true);
    const ready = drawn.size;
    for (let w = 10; w <= 29.5; w += 0.25) floor.draw(pixels, { u: 0, w }, lut);
    expect(drawn.size, 'nothing was missing on the way').toBe(ready);

    // without time it does a little and goes on in the next frame
    const slow = lazy();
    const other = new Floor(view, slow.ground);
    other.prepare({ u: 0, w: 10 }, 20, () => false);
    expect(slow.drawn.size).toBe(0);
    let asked = 0;
    for (const least of [2, 4, 6]) {
      other.prepare({ u: 0, w: 10 }, 20, () => ++asked % 3 !== 0);
      expect(slow.drawn.size).toBe(least);
    }
    // the end of the ground is no reason to stumble
    other.prepare({ u: 0, w: 125 }, 40, () => true);
  });
});
