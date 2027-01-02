import { afterEach, describe, expect, it, vi } from 'vitest';
import { Picture, RINGS } from '@monster-league/shared-core/stage';
import type { BarState, Prompt } from '@monster-league/shared-core/ui16';
import { WINDOWS, roomIn, writeAll, type Room } from '../../../shared-core/src/stage/testWindows';
import { createMatch, step } from '../sim/sim';
import type { MatchState, TeamId } from '../sim/types';
import { HockeyStage } from './hockeyStage';
import { blockTeam as team, props, tagged } from './testGame';

// Whole matches: they take a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

afterEach(() => vi.restoreAllMocks());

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
    show.draw(['home-1']);
    const lit = amount(RINGS.carrier);
    expect(lit).toBeGreaterThan(20);
    expect(lit).toBeLessThan(120);
    match.phase = 'FACEOFF';
    show.update(1 / 60, match, (skater) => skater, match.puck);
    show.draw(['home-1']);
    expect(amount(RINGS.carrier)).toBe(0);
  });

  it('puts a ring under you, and another one under an opponent with the puck', () => {
    for (const [carrier, hunted] of [
      ['home-1', false],
      ['away-1', true],
    ] as const) {
      const { show, amount } = play(carriedBy(carrier));
      show.draw(['home-1']);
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

/** As much as the interface ever writes over the ice while the puck can be seen. */
const BAR: BarState = {
  home: { team: 'nightstalkers', score: 10 },
  away: { team: 'reapers', score: 12 },
  period: '3RD',
  clock: '0:59',
  tab: 'OPENING RUSH',
};
const PROMPTS: readonly Prompt[] = [
  { button: 'A', label: 'SHOOT' },
  { button: 'B', label: 'PASS' },
  { button: 'C', label: 'TURBO' },
  { button: 'B', label: 'SWITCH' },
  { button: 'C', label: 'CHECK' },
];
const words = (picture: Picture, room: Room) => (): void =>
  writeAll(picture, room, BAR, 'OPENING RUSH IN 5 - THE CLOCK WAITS', PROMPTS);

describe('the puck', () => {
  it.each(Object.entries(WINDOWS))('is in view on every frame of a match %s', (_, window) => {
    const room = roomIn(window);
    const { width, height, insets } = room;
    const { lowerLeft: left = { width: 0, height: 0 }, lowerRight: right = left } = insets;
    const show = new HockeyStage(props, { home: team(), away: team() }, 'home');
    const shown = tagged('puck');
    const picture = new Picture(width, height);
    show.resize(picture, insets);
    const seen = new Set<string>();
    let frames = 0;
    /** Moments in which the puck was not to be seen. */
    const lost: string[] = [];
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
        const underThumb =
          (x - 6 < left.width && y >= height - left.height) ||
          (x + 6 >= width - right.width && y >= height - right.height);
        // the prompts have the last sixteen lines
        const low = height - insets.bottom - 16;
        const inView = x >= 6 && x < width - 6 && y >= insets.top + 8 && y < low;
        const name = `${match.phase} at ${match.time.toFixed(2)} s: ${x}, ${y}`;
        if (underThumb || !inView) lost.push(name);
        // Once a second with all that is drawn over the ice, and the words of the moment.
        if (frames++ % 60 > 0) continue;
        show.draw([], words(picture, room));
        if (shown(picture) !== 1) lost.push(`${name}, covered`);
      }
    };
    watch(1);
    watch(4);
    // Play again: the next match begins where the last one ended.
    watch(5, 120);
    expect(lost).toEqual([]);
    const phases = ['FACEOFF', 'GOAL', 'MATCH_END', 'PENALTY', 'PERIOD_END', 'PLAY'];
    expect([...seen].sort()).toEqual(phases);
    expect(frames).toBeGreaterThan(60 * 200);
  });

  /** The corners, the boards, behind both nets and the middle, as the engine counts them. */
  const PLACES = [-100, -95, 0, 95, 100].flatMap((x) => [-45, 0, 45].map((y) => ({ x, y })));

  it.each(Object.entries(WINDOWS))('is never covered by anything %s', (_, window) => {
    const room = roomIn(window);
    const { width, height, insets } = room;
    const shown = tagged('puck');
    const picture = new Picture(width, height);
    const show = new HockeyStage(props, { home: team(), away: team() }, 'home');
    show.resize(picture, insets);
    const match = createMatch({ seed: 1, humans: ['home', 'away'] });
    const pass = (frames: number): void => {
      for (let i = 0; i < frames; i++) show.update(1 / 60, match, (skater) => skater, match.puck);
    };
    const check = (what: string): void => {
      show.draw(['home-1', 'away-1'], words(picture, room));
      expect(shown(picture), `${match.phase}, ${what}`).toBe(1);
    };
    match.winner = 'home';
    pass(1);
    for (const phase of ['PENALTY', 'PERIOD_END', 'MATCH_END'] as const) {
      match.phase = phase;
      match.phaseDelay = 0;
      for (const place of PLACES) {
        Object.assign(match.puck, place, { carrier: null, state: 'LOOSE' });
        pass(150);
        check(`${place.x}, ${place.y}`);
      }
    }
    // The hardest shots there are, up and down the ice: the camera comes behind.
    match.phase = 'PLAY';
    for (const way of [-1, 1]) {
      for (let x = -95; x <= 95; x += 1.5) {
        Object.assign(match.puck, { x: x * way, y: 20, shotActive: true });
        pass(1);
        if (Math.abs(x % 12) < 1.5) check(`shot at ${x * way}`);
      }
    }
  });

  it('stays on top of the words, wherever they are', () => {
    const shown = tagged('puck');
    const { show } = play(carriedBy('home-1'));
    show.draw(['home-1'], ({ pixels }) => pixels.fill(1));
    expect(shown(show.stage.picture)).toBe(1);
    // All the rest of the picture is words.
    const { pixels } = show.stage.picture;
    expect(pixels.filter((pixel) => pixel === 1).length).toBeGreaterThan(pixels.length * 0.95);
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
    expect(quickest).toBeLessThan(2.1);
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
