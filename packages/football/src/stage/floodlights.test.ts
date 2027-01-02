import { describe, expect, it } from 'vitest';
import { FAR_STEPS, Picture, toPicture } from '@monster-league/shared-core/stage';
import { LAMPS, drawBeams } from './floodlights';
import { FOOTBALL_LENS } from './graveyard';

const BEYOND = 132;
const FAR = toPicture(0x244924);

/** How many pixels both beams light, and on which row their lamps are, with the camera at `w`. */
function beam(w: number): { lit: number; lamp: number } {
  const picture = new Picture(480, 270);
  picture.pixels.fill(FAR);
  const view = FOOTBALL_LENS.view(480, 270);
  drawBeams({ picture, view, camera: { u: 0, w }, time: 0, sizeAt: () => 3 }, BEYOND);
  return {
    lit: picture.pixels.reduce((n, colour) => n + (colour === FAR ? 0 : 1), 0),
    // a mast is one size larger than what stands around it
    lamp: Math.round(view.rowOf(BEYOND - w)) - Math.round(LAMPS * FAR_STEPS[2]!),
  };
}

describe('floodlight beams', () => {
  const views = Array.from({ length: 240 }, (_, i) => beam(i * 0.5));

  it('stay dark while their lamp is above the picture', () => {
    const hidden = views.filter(({ lamp }) => lamp < 0);
    expect(hidden.length).toBeGreaterThan(10);
    expect(Math.max(...hidden.map(({ lit }) => lit))).toBe(0);
  });

  it('light up little by little as the lamp comes into view', () => {
    const shown = views.filter(({ lamp }) => lamp > 0 && lamp < 40);
    expect(shown.length).toBeGreaterThan(5);
    expect(shown[0]!.lit).toBeLessThan(2200);
    expect(shown.at(-1)!.lit).toBeGreaterThan(4000);
    // never less from one picture to the next, but for a few dots at the frayed edge
    shown.slice(1).forEach(({ lit }, i) => {
      expect(lit).toBeGreaterThanOrEqual(shown[i]!.lit * 0.99);
    });
  });
});
