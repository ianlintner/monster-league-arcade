/**
 * Teardown-safe readouts for the hockey scene's debug handle.
 *
 * Phaser's Shape.preDestroy (run when the game is destroyed or rebooted) nulls
 * an Arc's geom, so reading `puckDot.radius` on a handle whose scene was shut
 * down threw "Cannot read properties of null (reading 'radius')" in the desktop
 * full-match e2e. These helpers are written so the handle can report the last
 * known values instead of touching torn-down display objects; kept pure (no
 * Phaser import) so vitest can pin the behaviour in jsdom.
 */
import { VIEW } from './camera';

/** The one field on a puck-dot-like object the handle reads. */
export type RadiusReadable = { readonly radius?: number };

export interface PuckMetrics {
  /** Logical canvas pixels, as last drawn. */
  radiusLogical: number;
  /** Canvas CSS pixels per logical canvas pixel. */
  scale: number;
  radiusPx: number;
  diameterPx: number;
}

/** Empty bench result for a scene that has no canvas left to measure. */
export function emptyBench(): {
  frames: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  totalMs: number;
  over33: number;
} {
  return { frames: 0, avgMs: 0, p95Ms: 0, maxMs: 0, totalMs: 0, over33: 0 };
}

/** Canvas CSS pixels per logical canvas pixel (1 once torn down). */
export function canvasScale(disposed: boolean, clientWidth: number | undefined): number {
  if (disposed || !clientWidth) return 1;
  return clientWidth / VIEW.width;
}

/**
 * Read the puck dot's logical radius from `dot` and fold it into the last-known
 * value. Returns the stored radius and never throws on a destroyed Arc (whose
 * `radius` getter dereferences a null geom).
 */
export function readPuckRadius(
  disposed: boolean,
  dot: RadiusReadable | null,
  last: number,
): number {
  if (disposed || !dot) return last;
  let r: number | undefined;
  try {
    r = dot.radius;
  } catch {
    return last;
  }
  return typeof r === 'number' && Number.isFinite(r) ? r : last;
}

/** The handle's puck size fields for state(), from the live or last-known radius. */
export function puckMetrics(
  disposed: boolean,
  dot: RadiusReadable | null,
  last: number,
  scale: number,
): PuckMetrics {
  const radiusLogical = readPuckRadius(disposed, dot, last);
  return {
    radiusLogical,
    scale,
    radiusPx: radiusLogical * scale,
    diameterPx: radiusLogical * 2 * scale,
  };
}
