import { describe, expect, it } from 'vitest';
import {
  cameraForPuck,
  easeCamera,
  FULL_VIEW_WIDTH,
  nearestGoalX,
  puckScreenRadius,
  VIEW,
  worldToScreen,
} from './camera';
import { RINK } from '../sim/types';
import { GOAL_LINE_X } from '../sim/rink';
import { goalXFor } from './rinkArt';

describe('hockey camera', () => {
  it('keeps the puck and its nearest goal inside the visible frame', () => {
    for (const puck of [
      { x: 0, y: 0 },
      { x: 80, y: 20 },
      { x: -80, y: -20 },
      { x: RINK.length / 2 - 2, y: 0 },
    ]) {
      const f = cameraForPuck(puck);
      const p = worldToScreen(puck, f);
      const goal = worldToScreen({ x: nearestGoalX(puck), y: 0 }, f);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(VIEW.width);
      expect(goal.x).toBeGreaterThanOrEqual(0);
      expect(goal.x).toBeLessThanOrEqual(VIEW.width);
    }
  });

  it('never zooms out past the full rink', () => {
    for (const x of [-100, -50, 0, 50, 100]) {
      const f = cameraForPuck({ x, y: 0 });
      expect(f.viewWidth).toBeGreaterThanOrEqual(110);
      expect(f.viewWidth).toBeLessThanOrEqual(FULL_VIEW_WIDTH);
    }
  });

  it('keeps the puck legible without zooming out past full rink', () => {
    for (const x of [-95, -40, 0, 40, 95]) {
      const r = puckScreenRadius(cameraForPuck({ x, y: 0 }));
      // The puck must stay legible everywhere on the ice.
      expect(r).toBeGreaterThan(3);
    }
  });

  it('eases toward a target and reaches it', () => {
    const a = cameraForPuck({ x: 0, y: 0 });
    const b = cameraForPuck({ x: 80, y: 10 });
    let cur = a;
    for (let i = 0; i < 120; i++) cur = easeCamera(cur, b, 1 / 60);
    expect(cur.x).toBeCloseTo(b.x, 1);
    expect(cur.y).toBeCloseTo(b.y, 1);
  });

  it('aims the camera and presentation helpers at the sim goal line (±95 ft), both ends', () => {
    expect(GOAL_LINE_X).toBe(RINK.length / 2 - RINK.goalLine / 2);
    expect(GOAL_LINE_X).toBe(95);
    expect(nearestGoalX({ x: 10, y: 0 })).toBe(GOAL_LINE_X);
    expect(nearestGoalX({ x: -10, y: 0 })).toBe(-GOAL_LINE_X);
    expect(goalXFor('home')).toBe(GOAL_LINE_X);
    expect(goalXFor('away')).toBe(-GOAL_LINE_X);
  });
});
