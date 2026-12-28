import { describe, expect, it } from 'vitest';
import { Picture } from '@monster-league/shared-core/stage';
import type { HazardKind } from '../field/HazardManager';
import { FootballStage } from './footballStage';
import type { HazardSpot } from './hazards';
import type { MatchView } from './matchView';
import { anyProp, blockTeam, quietMatch } from './testMatch';

const trap = (kind: HazardKind, extra: Partial<HazardSpot> = {}): HazardSpot => ({
  id: `${kind}-1`,
  kind,
  x: 34,
  y: 6,
  radius: 1.8,
  armed: true,
  telegraphSeconds: 0,
  ...extra,
});

/** Draw one moment of a play with these traps on the field. */
function frameWith(
  hazards: readonly HazardSpot[],
  seconds = 0,
): { show: FootballStage; pixels: Uint32Array } {
  const show = new FootballStage(anyProp(), { home: blockTeam(), away: blockTeam() });
  const picture = new Picture(480, 270);
  show.resize(picture);
  const match: MatchView = { ...quietMatch({ los: 30 }), hazardManager: { hazards } };
  show.update(0, match);
  for (let t = 0; t < seconds; t += 1 / 60) show.update(1 / 60, match);
  show.draw(match);
  return { show, pixels: picture.pixels.slice() };
}

/** Changed pixels near the trap, everywhere else, and the highest one above its foot. */
function changes(hazards: readonly HazardSpot[], seconds = 0) {
  const { show, pixels } = frameWith(hazards, seconds);
  const plain = frameWith([], seconds).pixels;
  const { stage } = show;
  const foot = stage.floor.stand(hazards[0]!.y, 10 + hazards[0]!.x, stage.camera);
  let [near, elsewhere, tall] = [0, 0, 0];
  pixels.forEach((colour, at) => {
    if (colour === plain[at]) return;
    const [dx, dy] = [(at % 480) - foot.x, foot.y - Math.floor(at / 480)];
    if (Math.abs(dx) > 45 || dy > 90 || dy < -30) elsewhere++;
    else {
      near++;
      tall = Math.max(tall, dy);
    }
  });
  return { near, elsewhere, tall };
}

describe('traps on the field', () => {
  it.each(['TOMBSTONE', 'OPEN_GRAVE', 'MINE', 'BOG', 'SLUDGE'] as const)(
    'shows a %s where the match has it, and only there',
    (kind) => {
      const { near, elsewhere } = changes([trap(kind)]);
      expect(near).toBeGreaterThan(120);
      expect(elsewhere).toBe(0);
    },
  );

  it.each(['MINE', 'SLUDGE'] as const)('removes a %s that went off or was cleared', (kind) => {
    expect(changes([trap(kind, { armed: false })]).near).toBe(0);
  });

  it('warns of a geyser on the ground before it shoots up', () => {
    const warning = changes([trap('LAVA_GEYSER', { armed: false, telegraphSeconds: 0.4 })]);
    expect(warning.near).toBeGreaterThan(120);
    expect(warning.tall).toBeLessThan(26);
    const eruption = changes([trap('LAVA_GEYSER', { armed: true, telegraphSeconds: 0.3 })]);
    expect(eruption.tall).toBeGreaterThan(38);
  });

  it('grows the warning until the geyser erupts', () => {
    const at = (telegraphSeconds: number): number => {
      const { pixels } = frameWith([trap('LAVA_GEYSER', { armed: false, telegraphSeconds })]);
      const early = frameWith([trap('LAVA_GEYSER', { armed: false, telegraphSeconds: 1 })]).pixels;
      return pixels.reduce((n, colour, i) => n + (colour === early[i] ? 0 : 1), 0);
    };
    expect(at(0.1)).toBeGreaterThan(at(0.6));
    expect(at(0.6)).toBeGreaterThan(0);
  });
});
