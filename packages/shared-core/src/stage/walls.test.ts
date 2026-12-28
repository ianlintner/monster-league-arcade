import { describe, expect, it } from 'vitest';
import { GroundView } from './groundView';
import { wallAlong, wallColumns, type WallColumn, type WallPoint } from './walls';

const view = new GroundView({ width: 480, height: 270, nearScale: 12, tilt: 0.8, farRatio: 0.72 });

function columns(u: number, camera = { u: 6, w: 40 }): WallColumn[] {
  const found: WallColumn[] = [];
  wallColumns(view, camera, u, 0, 120, 2.4, (column) => found.push(column));
  return found;
}

describe('wallColumns', () => {
  it('meets the ground where a body on that side line stands', () => {
    const inView = columns(25).filter(({ y }) => y >= 0 && y <= 269);
    expect(inView.length).toBeGreaterThan(20);
    for (const { x, y, w } of inView) {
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

describe('wallAlong', () => {
  /** A wall that comes up the left side, turns a round corner and runs across the far end. */
  const path: WallPoint[] = [];
  let along = 0;
  const add = (u: number, w: number): void => {
    const last = path.at(-1);
    if (last) along += Math.hypot(u - last.u, w - last.w);
    path.push({ u, w, along });
  };
  for (let w = 20; w < 62; w += 1) add(-14, w);
  for (let a = 0; a <= 90; a += 6) {
    const turn = (a * Math.PI) / 180;
    add(-6 - 8 * Math.cos(turn), 62 + 8 * Math.sin(turn));
  }
  for (let u = -5; u <= 14; u += 1) add(u, 70);
  const camera = { u: 0, w: 40 };
  const seen: WallColumn[] = [];
  wallAlong(view, camera, path, 2, (column) => seen.push(column));

  it('visits every picture column of the wall exactly once', () => {
    const columns = seen.map((c) => c.x).sort((a, b) => a - b);
    expect(columns.length).toBeGreaterThan(200);
    expect(columns).toEqual(Array.from({ length: columns.length }, (_, i) => columns[0]! + i));
  });

  it('stands where the ground point of the path is', () => {
    // The column of the very last point belongs to whatever comes next.
    const inView = path
      .slice(0, -1)
      .map((point) => ({ point, foot: view.project(point.u, point.w, camera) }))
      .filter(({ foot: { x, y } }) => y >= 0 && y <= 269 && x >= 2 && x <= 477);
    expect(inView.length).toBeGreaterThan(40);
    for (const { point, foot } of inView) {
      const column = seen.find((c) => c.x === foot.x);
      const name = `${point.u}, ${point.w}`;
      expect(column, name).toBeDefined();
      expect(Math.abs(column!.w - point.along), name).toBeLessThan(1.6);
    }
  });
});
