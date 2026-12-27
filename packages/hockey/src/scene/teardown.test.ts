import { describe, expect, it } from 'vitest';
import { canvasScale, emptyBench, puckMetrics, readPuckRadius } from './teardown';

/**
 * The debug handle on window.__mlh must survive a scene teardown. Phaser's
 * Shape.preDestroy nulls an Arc's geom, so reading `puckDot.radius` on a handle
 * whose scene was shut down threw "Cannot read properties of null (reading
 * 'radius')" in the desktop full-match e2e. These tests pin the class: the
 * radius read falls back to the last known value once the scene is disposed,
 * and never throws on a destroyed Arc.
 */
describe('hockey teardown-safe readouts', () => {
  it('reads a live Arc radius and folds it into the last-known value', () => {
    const dot = { radius: 14 };
    expect(readPuckRadius(false, dot, 9)).toBe(14);
    const m = puckMetrics(false, dot, 9, 960 / 960);
    expect(m.radiusLogical).toBe(14);
    expect(m.radiusPx).toBe(14);
    expect(m.diameterPx).toBe(28);
  });

  it('never throws on a destroyed Arc whose geom was nulled (radius getter throws)', () => {
    // What Phaser leaves after Shape.preDestroy: the getter dereferences a null geom.
    const destroyed = {
      get radius(): number {
        throw new TypeError("Cannot read properties of null (reading 'radius')");
      },
    };
    expect(readPuckRadius(false, destroyed, 9)).toBe(9);
  });

  it('reports the last known radius once the scene is disposed', () => {
    const destroyed = { radius: 999 };
    expect(readPuckRadius(true, destroyed, 9)).toBe(9);
    const m = puckMetrics(true, destroyed, 9, 1);
    expect(Number.isFinite(m.radiusPx)).toBe(true);
    expect(m.diameterPx).toBe(18);
  });

  it('scales by canvas width and falls back to 1 when torn down', () => {
    expect(canvasScale(false, 480)).toBeCloseTo(0.5);
    expect(canvasScale(false, undefined)).toBe(1);
    expect(canvasScale(true, 480)).toBe(1);
  });

  it('reports an empty bench for a scene with no canvas left', () => {
    expect(emptyBench()).toEqual({
      frames: 0,
      avgMs: 0,
      p95Ms: 0,
      maxMs: 0,
      totalMs: 0,
      over33: 0,
    });
  });
});
