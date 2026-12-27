import { describe, expect, it } from 'vitest';
import { GroundView } from './groundView';
import { wallColumns, type WallColumn } from './walls';

const view = new GroundView({ width: 480, height: 270, nearScale: 12, tilt: 0.8, farRatio: 0.72 });

function columns(u: number, camera = { u: 6, w: 40 }): WallColumn[] {
  const found: WallColumn[] = [];
  wallColumns(view, camera, u, 0, 120, 2.4, (column) => found.push(column));
  return found;
}

describe('wallColumns', () => {
  it('meets the ground where a body on that side line stands', () => {
    for (const { x, y, w } of columns(25)) {
      if (y < 0 || y > 269) continue;
      const foot = view.project(25, w, { u: 6, w: 40 });
      expect(Math.abs(foot.x - x), `column ${x}`).toBeLessThanOrEqual(1);
      expect(foot.y).toBe(y);
    }
  });

  it('has no gaps: every column from the first to the last is there once', () => {
    for (const u of [25, -13, 20]) {
      const found = columns(u).map((c) => c.x);
      expect(found.length).toBeGreaterThan(20);
      expect(found).toEqual(Array.from({ length: found.length }, (_, i) => found[0]! + i));
    }
  });

  it('comes toward the camera going outward, on both sides', () => {
    const right = columns(24);
    expect(right.at(-1)!.y).toBeGreaterThan(right[0]!.y);
    expect(right.at(-1)!.w).toBeLessThan(right[0]!.w);
    const left = columns(-12);
    expect(left[0]!.y).toBeGreaterThan(left.at(-1)!.y);
  });

  it('goes on below the picture while its top still shows', () => {
    // Seen from the side line's near end the foot is below the last line.
    expect(Math.max(...columns(19).map((c) => c.y))).toBeGreaterThan(269);
  });

  it('is not there when it is out of view', () => {
    expect(columns(60)).toHaveLength(0);
    const far: WallColumn[] = [];
    wallColumns(view, { u: 0, w: 40 }, 20, 0, 30, 2.4, (c) => far.push(c));
    expect(far).toHaveLength(0);
  });
});
