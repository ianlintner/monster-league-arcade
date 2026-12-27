import { describe, expect, it } from 'vitest';
import {
  Picture,
  RINGS,
  SIZE_STEPS,
  makeKit,
  type PictureInsets,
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

describe('the puck', () => {
  const bars = { top: 13, right: 0, bottom: 16, left: 0 };
  /** Windows as the players have them. Held sideways, a thumb lies over each lower corner. */
  const windows: Record<string, { width: number; height: number; insets: PictureInsets }> = {
    'on a laptop': { width: 480, height: 270, insets: bars },
    'on an upright phone': { width: 293, height: 633, insets: { ...bars, bottom: 206 } },
    'on a sideways phone': {
      width: 633,
      height: 293,
      insets: {
        ...bars,
        lowerLeft: { width: 114, height: 115 },
        lowerRight: { width: 131, height: 84 },
      },
    },
  };

  it.each(Object.entries(windows))('is in view on every frame of a match %s', (_, window) => {
    const { width, height, insets } = window;
    const { lowerLeft: left = { width: 0, height: 0 }, lowerRight: right = left } = insets;
    const show = new HockeyStage(props, { home: team(), away: team() }, 'home');
    show.resize(new Picture(width, height), insets);
    const seen = new Set<string>();
    /** Watch a match until a second after its end, or only for some ticks. */
    const watch = (seed: number, ticks = Infinity): void => {
      const match = createMatch({ seed, humans: [] });
      let heard = 0;
      for (let after = 0; after < 60 && match.ticks < ticks;) {
        step(match);
        while (heard < match.events.length) show.event(match.events[heard++]!);
        show.update(1 / 60, match, (skater) => skater, match.puck);
        seen.add(match.phase);
        if (match.phase === 'MATCH_END') after++;

        const { floor, camera } = show.stage;
        const { x, y } = floor.stand(show.puckSpot.u, show.puckSpot.w, camera);
        const name = `${match.phase} at ${match.time.toFixed(2)} s: ${x}, ${y}`;
        expect(x >= 6 && x < width - 6, name).toBe(true);
        expect(y >= insets.top + 8 && y < height - insets.bottom, name).toBe(true);
        const underThumb =
          (x - 6 < left.width && y >= height - left.height) ||
          (x + 6 >= width - right.width && y >= height - right.height);
        expect(underThumb, name).toBe(false);
      }
    };
    watch(1);
    watch(4);
    // Play again: the next match begins where the last one ended.
    watch(5, 120);
    const phases = ['FACEOFF', 'GOAL', 'MATCH_END', 'PENALTY', 'PERIOD_END', 'PLAY'];
    expect([...seen].sort()).toEqual(phases);
  });

  it('never jumps, not even when the rules move it across the rink at once', () => {
    const { show, match, update } = play((state) => {
      Object.assign(state.puck, { x: 20, y: 43, carrier: null, state: 'LOOSE' });
    });
    match.puck.y = -43;
    let quickest = 0;
    for (let frame = 0; frame < 60; frame++) {
      const { u, w } = show.puckSpot;
      update(1 / 60);
      quickest = Math.max(quickest, Math.hypot(show.puckSpot.u - u, show.puckSpot.w - w));
    }
    expect(quickest).toBeLessThan(4.5);
    expect(show.puckSpot.u).toBeCloseTo(-43, 1);
  });

  it('rests under the winners’ cheers when the match is over', () => {
    const { show, match, update } = play(carriedBy('away-1'));
    match.phase = 'MATCH_END';
    match.winner = 'away';
    for (let frame = 0; frame < 60; frame++) update(1 / 60);
    for (const { team: side, move } of show.cast) {
      expect(move).toBe(side === 'away' ? 'cheer' : 'stand');
    }
  });
});
