import { describe, expect, it } from 'vitest';
import { GroundView, Picture, toPicture } from '@monster-league/shared-core/stage';
import { drawBeams } from './floodlights';

const MAST = { u: -20, w: 130 };
const FAR = toPicture(0x244924);

/** How many pixels the beam lights, and on which row its lamp is, with the camera at `w`. */
function beam(w: number): { lit: number; lamp: number } {
  const picture = new Picture(480, 270);
  picture.pixels.fill(FAR);
  const view = new GroundView({
    width: 480,
    height: 270,
    nearScale: 10,
    tilt: 0.84,
    farRatio: 0.72,
  });
  const camera = { u: 0, w };
  drawBeams({ picture, view, camera, time: 0, sizeAt: () => 3 }, [MAST]);
  return {
    lit: picture.pixels.reduce((n, colour) => n + (colour === FAR ? 0 : 1), 0),
    lamp: view.project(MAST.u, MAST.w, camera).y - 30 * 0.64,
  };
}

describe('floodlight beams', () => {
  const views = Array.from({ length: 80 }, (_, i) => beam(60 + i * 0.5));

  it('stay dark while their lamp is above the picture', () => {
    const hidden = views.filter(({ lamp }) => lamp < 0);
    expect(hidden.length).toBeGreaterThan(10);
    expect(Math.max(...hidden.map(({ lit }) => lit))).toBe(0);
  });

  it('light up little by little as the lamp comes into view', () => {
    const shown = views.filter(({ lamp }) => lamp >= 0 && lamp < 40);
    expect(shown.length).toBeGreaterThan(5);
    expect(shown[0]!.lit).toBeLessThan(400);
    expect(shown.at(-1)!.lit).toBeGreaterThan(900);
    shown.slice(1).forEach(({ lit }, i) => expect(lit).toBeGreaterThanOrEqual(shown[i]!.lit));
  });
});
