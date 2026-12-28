import { describe, expect, it } from 'vitest';
import { Bursts } from './burst';
import { GroundView } from './groundView';
import { Picture } from './picture';

const view = new GroundView({
  width: 480,
  height: 270,
  nearScale: 10,
  tilt: 0.8,
  farRatio: 0.72,
});
const camera = { u: 0, w: 0 };

/** Pixels that are lit, and how far the outermost is from the middle of the burst. */
function lit(bursts: Bursts): { count: number; reach: number } {
  const picture = new Picture(480, 270);
  bursts.draw(picture, view, camera);
  const { x, y } = view.project(2, 10, camera);
  const [count, reach] = picture.pixels.reduce(
    ([n, far], colour, at) => {
      if (colour === 0) return [n, far];
      const d = Math.hypot((at % 480) - x, Math.floor(at / 480) - y);
      return [n + 1, Math.max(far, d)];
    },
    [0, 0],
  );
  return { count, reach };
}

describe('Bursts', () => {
  it('flashes where two bodies hit, grows and is gone after a fifth of a second', () => {
    const bursts = new Bursts();
    expect(lit(bursts).count).toBe(0);
    bursts.add({ u: 2, w: 10, lift: 0 });
    const first = lit(bursts);
    expect(first.count).toBeGreaterThan(40);
    bursts.update(0.07);
    expect(lit(bursts).reach).toBeGreaterThan(first.reach);
    bursts.update(0.2);
    expect(lit(bursts).count).toBe(0);
  });

  it('stands still while a hit holds the picture', () => {
    const bursts = new Bursts();
    bursts.add({ u: 2, w: 10, lift: 0 });
    const before = lit(bursts);
    bursts.update(0);
    expect(lit(bursts)).toEqual(before);
  });
});
