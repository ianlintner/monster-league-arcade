import { describe, expect, it } from 'vitest';
import {
  Picture,
  RINGS,
  SIZE_STEPS,
  makeKit,
  type PropArt,
  type PropBox,
  type SpriteFrame,
} from '@monster-league/shared-core/stage';
import { createMatch, step } from '../sim/sim';
import type { MatchState, TeamId } from '../sim/types';
import { HockeyStage } from './hockeyStage';

/** Plain blocks instead of pictures. */
const block = (width: number, height: number): SpriteFrame => ({
  width,
  height,
  footX: width >> 1,
  footY: height - 1,
  pixels: new Uint8Array(width * height).fill(1),
});
const art: PropArt = { kit: makeKit([0xdb6db6]), sizes: SIZE_STEPS.map(() => block(20, 16)) };
const props: PropBox = new Proxy(new Map<string, PropArt>(), {
  get: (map, key) => (key === 'get' ? () => art : Reflect.get(map, key, map)),
});
const team = () => ({
  book: { drawing: () => ({ frame: block(24, 48), flip: false }) },
  kit: makeKit([0x4992ff]),
  gloves: 0x922424,
});

function play(change: (match: MatchState) => void, up: TeamId = 'home') {
  const match = createMatch({ seed: 1, humans: ['home'] });
  match.phase = 'PLAY';
  change(match);
  const show = new HockeyStage(props, { home: team(), away: team() }, up);
  show.resize(new Picture(480, 270));
  const update = (dt: number): void => show.update(dt, match, (skater) => skater, match.puck);
  update(0);
  const amount = (colour: number): number =>
    show.stage.picture.pixels.reduce((n, pixel) => n + (pixel === colour ? 1 : 0), 0);
  return { show, match, update, amount };
}

/** Give the puck to a skater at the middle of the rink, with everybody else out of the way. */
const carriedBy = (id: string) => (match: MatchState) => {
  match.players.forEach((skater, i) => Object.assign(skater, { x: -60 + i * 12, y: -30 }));
  Object.assign(
    match.players.find((skater) => skater.id === id)!,
    { x: 0, y: 0 },
  );
  Object.assign(match.puck, { x: 2, y: 0, carrier: id, state: 'CARRIED' });
};

describe('HockeyStage', () => {
  it.each(['home', 'away'] as const)('has %s attack up the screen when you play them', (up) => {
    const { show } = play(() => {}, up);
    const goalie = (side: TeamId) => show.cast.find(({ id }) => id === `${side}-3`)!;
    expect(goalie(up).w).toBeLessThan(40);
    expect(goalie(up === 'home' ? 'away' : 'home').w).toBeGreaterThan(160);
  });

  it('lights up a puck that nobody has, so everybody sees where to go', () => {
    const loose = (match: MatchState): void => {
      match.players.forEach((skater, i) => Object.assign(skater, { x: -60 + i * 12, y: -30 }));
      Object.assign(match.puck, { x: 2, y: 0, carrier: null, state: 'LOOSE' });
    };
    const { show, match, amount } = play(loose);
    show.draw('home-1');
    const lit = amount(RINGS.carrier);
    expect(lit).toBeGreaterThan(20);
    expect(lit).toBeLessThan(120);
    match.phase = 'FACEOFF';
    show.update(1 / 60, match, (skater) => skater, match.puck);
    show.draw('home-1');
    expect(amount(RINGS.carrier)).toBe(0);
  });

  it('puts a ring under you, and another one under an opponent with the puck', () => {
    for (const [carrier, hunted] of [
      ['home-1', false],
      ['away-1', true],
    ] as const) {
      const { show, amount } = play(carriedBy(carrier));
      show.draw('home-1');
      expect(amount(RINGS.you), carrier).toBeGreaterThan(30);
      expect(amount(RINGS.carrier) > 30, carrier).toBe(hunted);
    }
  });

  it('rests with the puck in the net after a goal, not behind it', () => {
    const { show, update } = play((match) => {
      match.phase = 'GOAL';
      Object.assign(match.puck, { x: 97, y: 0, carrier: null, state: 'LOOSE' });
    });
    for (let i = 0; i < 60; i++) update(1 / 60);
    expect(show.puckSpot.w).toBeGreaterThan(189);
    expect(show.puckSpot.w).toBeLessThan(191.5);
  });
});

describe('the camera', () => {
  it.each([
    ['wide', 480, 270, { top: 13, right: 0, bottom: 16, left: 0 }],
    ['upright', 293, 633, { top: 13, right: 0, bottom: 190, left: 0 }],
  ] as const)('keeps the puck in the free part of a %s picture', (_, width, height, insets) => {
    const match = createMatch({ seed: 3, humans: [] });
    const show = new HockeyStage(props, { home: team(), away: team() }, 'home');
    show.resize(new Picture(width, height), insets);
    let [seen, played, lost, jumped] = [0, 0, 0, -Infinity];
    while (match.period === 1 && match.phase !== 'MATCH_END' && played < 60 * 120) {
      const { x: beforeX, y: beforeY } = match.puck;
      step(match);
      // The engine puts a puck that hits the boards on the other side of the rink, in one tick.
      // Nobody can follow that; the camera has to be there again within half a second.
      if (Math.hypot(match.puck.x - beforeX, match.puck.y - beforeY) > 20) jumped = match.ticks;
      while (seen < match.events.length) show.event(match.events[seen++]!);
      show.update(1 / 60, match, (skater) => skater, match.puck);
      if (match.phase !== 'PLAY') continue;
      played++;
      const { floor, follow } = show.stage;
      const { x, y } = floor.stand(show.puckSpot.u, show.puckSpot.w, follow.camera);
      const inside = x >= 0 && x < width && y >= insets.top && y < height - insets.bottom;
      if (!inside && match.ticks - jumped > 32) lost++;
    }
    // A period is a minute long.
    expect(played).toBeGreaterThanOrEqual(60 * 60);
    expect(lost).toBe(0);
  });
});
