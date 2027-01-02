import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectToScreen } from '@monster-league/shared-core';
import { Picture, RINGS } from '@monster-league/shared-core/stage';
import type { BarState, Prompt } from '@monster-league/shared-core/ui16';
import { WINDOWS, roomIn, writeAll } from '../../../shared-core/src/stage/testWindows';
import { FootballStage } from './footballStage';
import type { MatchView } from './matchView';
import { anyProp, blockTeam, quietMatch, runningMatch, tagged } from './testMatch';

// Hundreds of finished pictures: that takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

/** Where in the picture a colour shows, as pixel numbers. */
const spotsOf = ({ stage: { picture } }: FootballStage, colour: number): number[] =>
  [...picture.pixels.keys()].filter((at) => picture.pixels[at] === colour);

afterEach(() => vi.restoreAllMocks());

function open(match: MatchView): FootballStage {
  const teams = {
    home: blockTeam(),
    away: { ...blockTeam(), zone: { name: 'GUESTS', field: 0x492424, letters: 0xffffff } },
  };
  const show = new FootballStage(anyProp(), teams);
  show.resize(new Picture(480, 270));
  show.update(0, match);
  return show;
}

describe('FootballStage', () => {
  it.each([
    ['home', 'away', 'GUESTS'],
    ['away', 'home', 'TEST'],
  ] as const)('has %s with the ball at the bottom, attacking up', (offense, defense, target) => {
    const show = open({ ...runningMatch(40, offense), mode: 'PRE_SNAP' });
    const of = (team: string) => show.cast.filter(({ id }) => id.startsWith(team));
    expect(of(offense)).toHaveLength(7);
    expect(of(defense)).toHaveLength(7);
    for (const { id, w } of of(offense)) expect(w, id).toBeLessThan(50);
    for (const { id, w } of of(defense)) expect(w, id).toBeGreaterThan(50);
    // The end zone at the top belongs to the team that defends it.
    expect(show.arena.marks.far.name).toBe(target);
  });

  it.each(['home', 'away'] as const)(
    'has two huddles side by side when %s calls a play',
    (ball) => {
      const show = open(quietMatch({ los: 40, possession: ball }));
      const across = (team: string) =>
        show.cast.filter(({ id }) => id.startsWith(team)).map(({ u }) => u);
      expect(across('home')).toHaveLength(7);
      expect(across('away')).toHaveLength(7);
      // the home team is always on the left, with air between the two
      expect(Math.min(...across('away')) - Math.max(...across('home'))).toBeGreaterThan(3);
    },
  );

  it.each(Object.entries(WINDOWS))(
    'has the kicker of a try whole in the picture while he waits %s',
    (_, window) => {
      // nobody chooses cards for the computer, so nothing raises the picture
      const quiet = quietMatch({ los: 40, possession: 'away' });
      const match = { ...quiet, mode: 'BANNER' as const, patChoice: {} };
      const { width, height, insets } = roomIn(window);
      const show = new FootballStage(anyProp(), { home: blockTeam(), away: blockTeam() });
      show.resize(new Picture(width, height), insets);
      for (let frame = 0; frame < 90; frame++) show.update(1 / 60, match);
      const kicker = show.cast.find(({ id }) => id === 'away-RB1')!;
      const { floor, view, camera } = show.stage;
      const feet = floor.stand(kicker.u, kicker.w, camera);
      expect(view.height - feet.y, 'rows under his feet').toBeGreaterThan(2);
    },
  );

  it('cuts to the new spot when the ball changes hands instead of flying over the field', () => {
    const show = open(quietMatch({ los: 80, possession: 'home' }));
    const before = show.stage.camera.w;
    const turned = quietMatch({ los: 20, possession: 'away' });
    show.update(1 / 60, turned);
    const after = show.stage.camera.w;
    expect(before - after).toBeGreaterThan(50);
    show.update(1 / 60, turned);
    expect(show.stage.camera.w).toBeCloseTo(after, 6);
  });
});

describe('the ball', () => {
  it.each([
    ['you run with it, one ring', -1, false],
    ['you hunt him, two rings', 2, true],
  ])('shows who has it: %s', (_, highlightDefender, hunting) => {
    const match = { ...runningMatch(), highlightDefender };
    const show = open(match);
    show.draw(match);
    expect(spotsOf(show, RINGS.you).length).toBeGreaterThan(30);
    expect(spotsOf(show, RINGS.carrier).length > 30).toBe(hunting);
  });

  it('shows on the grass where a throw comes down, closing in on the spot', () => {
    const throwAt = (t: number) => {
      const flight = { fromX: -5, fromY: 0, toX: 12, toY: 6, t, dur: 1, style: 'LOB' as const };
      const match = { ...runningMatch(40), liveElapsed: 9, ballFlight: flight };
      // nobody stands in the way
      for (const actor of match.live!.actors) Object.assign(actor, { x: -4, y: -20 });
      const show = open(match);
      show.draw(match);
      const foot = show.stage.floor.stand(6, 50 + 12, show.stage.camera);
      const ring = spotsOf(show, RINGS.carrier);
      expect(ring.length).toBeGreaterThan(10);
      const across = ring.map((at) => (at % 480) - foot.x);
      expect(Math.abs(Math.max(...across) + Math.min(...across))).toBeLessThanOrEqual(2);
      return Math.max(...across);
    };
    expect(throwAt(0.1)).toBeGreaterThan(throwAt(0.8));
  });

  it('is up in the air on the way and in the hands before and after', () => {
    const height = (extra: Partial<MatchView>): number => {
      const match = { ...runningMatch(40), ...extra };
      // nobody stands in the way of a throw
      const others = match.live!.actors.filter(({ side }) => side === 'DEFENSE');
      if (extra.ballFlight) others.forEach((actor) => Object.assign(actor, { x: -4, y: -20 }));
      const show = open(match);
      return show.ball.lift;
    };
    const flight = { fromX: -5, fromY: 0, toX: 12, toY: 6, dur: 1, style: 'LOB' as const };
    expect(height({})).toBeLessThan(4);
    expect(height({ ballFlight: { ...flight, t: 0.5 } })).toBeGreaterThan(6);
    expect(height({ ballFlight: { ...flight, t: 1 } })).toBeLessThan(4);
  });

  it('leaves out a second ball when the carrier sprite already draws it, and hides behind-body balls', () => {
    const teamWith = (ball: 'behind' | 'front' | 'drawn') => {
      const base = blockTeam();
      return {
        ...base,
        dressed: (pos: string) => {
          const { book, kit } = base.dressed(pos);
          return {
            kit,
            book: {
              drawing: (pose, size) => ({
                ...book.drawing(pose, size),
                hold: { x: 0, y: -24, ball },
              }),
            },
          };
        },
      } satisfies ReturnType<typeof blockTeam>;
    };
    const drawCase = (ball: 'behind' | 'front' | 'drawn') => {
      vi.restoreAllMocks();
      const shown = tagged('ball');
      const match = runningMatch(40);
      const show = new FootballStage(anyProp(), { home: teamWith(ball), away: blockTeam() });
      show.resize(new Picture(480, 270));
      show.update(0, match);
      show.draw(match);
      return { show, shown: shown(show.stage.picture) };
    };

    const drawnCase = drawCase('drawn');
    expect(drawnCase.show.ball.drawn).toBe(true);
    expect(Number.isNaN(drawnCase.shown)).toBe(true);

    const behindCase = drawCase('behind');
    expect(behindCase.show.ball.beyond).toBe(true);
    expect(behindCase.shown).toBe(0);

    const frontCase = drawCase('front');
    expect(frontCase.show.ball.beyond).toBeUndefined();
    expect(frontCase.show.ball.drawn).toBeUndefined();
    expect(frontCase.shown).toBe(1);
  });
});

describe('the ball in the finished picture', () => {
  /** As much as the interface ever writes while the ball moves. */
  const bar: BarState = {
    home: { team: 'nightstalkers', score: 21 },
    away: { team: 'reapers', score: 14 },
    ball: 'home',
    period: '4TH',
    clock: '2:31',
    tab: '3RD & GOAL',
  };
  const notice = 'NASTY REFUSED - THE DEMON REF CANNOT BE BOUGHT';
  const prompts: readonly Prompt[] = [
    { button: 'C', label: 'FIND RECEIVERS' },
    { button: 'B', label: 'DROP THE GAS' },
  ];

  it.each(Object.entries(WINDOWS))('is never covered by anything %s', (_, window) => {
    const room = roomIn(window);
    const { width, height, insets } = room;
    const shown = tagged('ball');
    const picture = new Picture(width, height);
    const show = new FootballStage(anyProp(), { home: blockTeam(), away: blockTeam() });
    show.resize(picture, insets);
    const check = (match: MatchView, what: string): void => {
      show.draw(match, () => writeAll(picture, room, bar, notice, prompts));
      expect(shown(picture), what).toBe(1);
    };

    // Wherever a play ends, between all the players who came to stop it.
    for (const los of [2, 50, 98]) {
      for (const [w, u] of [
        [1, -26],
        [10 + los, 0],
        [119, 26],
      ] as const) {
        const match = runningMatch(los);
        match.live!.actors.forEach((actor, i) => {
          Object.assign(actor, { x: w - 10 - los + (i % 3) - 1, y: u + (i % 5) - 2 });
        });
        Object.assign(match.live!.carrier, { x: w - 10 - los, y: u });
        for (let frame = 0; frame < 120; frame++) show.update(1 / 60, match);
        check(match, `carried at ${w}, ${u}`);
        const over = { ...match, mode: 'BANNER' as const, ballHolderId: null };
        for (let frame = 0; frame < 3; frame++) show.update(1 / 60, over);
        check(over, `lying at ${w}, ${u}`);
      }
    }

    // Throws near and far, as quick as the rules make them, past the letter of the one who waits.
    for (const [los, x, y, style, speed] of [
      [10, 45, 18, 'LOB', 13],
      [60, 45, -18, 'BULLET', 22],
      [95, 13, 18, 'LOB', 13],
      [40, 0, 0, 'LOB', 13],
      [97, 3, 4, 'LOB', 13],
    ] as const) {
      const match = { ...runningMatch(los), windowsOpen: true };
      const catcher = match.live!.actors.find(({ slot }) => slot === 'WR/TE')!;
      Object.assign(catcher, { x, y });
      for (let frame = 0; frame < 60; frame++) show.update(1 / 60, match);
      const dur = Math.max(0.45, Math.hypot(x + 6, y) / speed);
      const every = Math.ceil(dur * 4);
      for (let frame = 0; frame / 60 <= dur; frame++) {
        const flight = { fromX: -6, fromY: 0, toX: x, toY: y, t: frame / 60, dur, style };
        const flying = { ...match, ballFlight: flight };
        show.update(1 / 60, flying);
        if (frame % every > 0) continue;
        // Somebody falls so far below the ball that his name comes to lie right on it.
        const { floor, view, camera } = show.stage;
        const foot = floor.stand(show.ball.u, show.ball.w, camera);
        const high = foot.y - Math.round(show.ball.lift * foot.scale);
        const below = (pixels: number): { x: number; y: number } => {
          const { u, w } = view.unproject(foot.x, high + pixels, camera);
          return projectToScreen(w, 26.5 + u);
        };
        show.casualties([{ ...below(56), ttl: 1, label: 'LURCH LIQUIDATED!' }], 1 / 60);
        const hit = below(42);
        show.popups([{ x: hit.x, y: hit.y - 20, text: '-12', color: 0xff9224, ttl: 1 }], 1 / 60);
        check(flying, `${frame} frames after a ${style} from ${los} to ${x}, ${y}`);
      }
    }
  });

  it('stays on top of the words, wherever they are', () => {
    const shown = tagged('ball');
    const match = runningMatch();
    const show = open(match);
    show.draw(match, ({ pixels }) => pixels.fill(1));
    expect(shown(show.stage.picture)).toBe(1);
    // All the rest of the picture is words.
    const { pixels } = show.stage.picture;
    expect(pixels.filter((pixel) => pixel === 1).length).toBeGreaterThan(pixels.length * 0.95);
  });
});

describe('the camera', () => {
  it.each([
    ['wide', 480, 270, { top: 13, right: 0, bottom: 16, left: 0 }],
    ['upright', 293, 633, { top: 13, right: 0, bottom: 190, left: 0 }],
  ] as const)('keeps the ball in the free part of a %s picture', (_, width, height, insets) => {
    // From goal line to goal line, and to both sides.
    for (const [los, side] of [
      [3, -1],
      [40, 1],
      [75, -1],
      [97, 1],
    ] as const) {
      const match = runningMatch(los);
      const show = new FootballStage(anyProp(), { home: blockTeam(), away: blockTeam() });
      show.resize(new Picture(width, height), insets);
      for (let frame = 0; frame < 300; frame++) {
        match.live!.command({ steerX: frame > 40 ? 1 : 0, steerY: side });
        match.live!.advance();
        show.update(1 / 60, match);
        const { floor, follow } = show.stage;
        const { x, y } = floor.stand(show.ball.u, show.ball.w, follow.camera);
        const name = `${los} yards, frame ${frame}: ${x},${y}`;
        expect(x >= 0 && x < width, name).toBe(true);
        expect(y >= insets.top && y < height - insets.bottom, name).toBe(true);
      }
    }
  });
});

describe('a casualty', () => {
  /** The match hands over the spot in the pixels of the old look. */
  const fallenAt = (x: number, y: number, ttl = 2) => {
    const spot = projectToScreen(10 + x, 26.5 + y);
    return [{ x: spot.x, y: spot.y, ttl, label: 'LURCH LIQUIDATED!' }];
  };

  it('is named where it fell', () => {
    const match = quietMatch({ los: 30 });
    const show = open(match);
    show.draw(match);
    expect(show.labels).toEqual([]);
    show.casualties(fallenAt(34, 5), 1 / 60);
    show.draw(match);
    const foot = show.stage.floor.stand(5, 44, show.stage.camera);
    expect(show.labels.map(({ text }) => text)).toEqual(['LURCH LIQUIDATED!']);
    expect(Math.abs(show.labels[0]!.x - foot.x)).toBeLessThan(3);
    expect(show.labels[0]!.y).toBeLessThan(foot.y - 20);
    show.draw(match);
    expect(show.labels, 'only as long as the match says so').toEqual([]);
  });

  it('comes apart once, and its name goes away', () => {
    const show = open(quietMatch({ los: 30 }));
    const calm = show.stage.particles.count;
    const left = show.casualties(fallenAt(34, 5), 0.5);
    expect(left).toHaveLength(1);
    const flying = show.stage.particles.count;
    expect(flying).toBeGreaterThan(calm + 8);
    expect(show.casualties(left, 0.5)).toHaveLength(1);
    expect(show.stage.particles.count).toBe(flying);
    expect(show.casualties(left, 1.1)).toHaveLength(0);
  });
});
