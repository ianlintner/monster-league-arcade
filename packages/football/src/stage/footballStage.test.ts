import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectToScreen } from '@monster-league/shared-core';
import {
  Picture,
  RINGS,
  drawStandInHud,
  standInInsets,
  toPicture,
  type HudLines,
} from '@monster-league/shared-core/stage';
import { FootballStage } from './footballStage';
import type { MatchView } from './matchView';
import { WINDOWS, anyProp, blockTeam, quietMatch, runningMatch, tagged } from './testMatch';

// Hundreds of finished pictures: that takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const RED = toPicture(0xff2449);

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
    const show = open(quietMatch({ los: 40, possession: offense }));
    const of = (team: string) => show.cast.filter(({ id }) => id.startsWith(team));
    expect(of(offense)).toHaveLength(7);
    expect(of(defense)).toHaveLength(7);
    for (const { id, w } of of(offense)) expect(w, id).toBeLessThan(50);
    for (const { id, w } of of(defense)) expect(w, id).toBeGreaterThan(50);
    // The end zone at the top belongs to the team that defends it.
    expect(show.arena.marks.far.name).toBe(target);
  });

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
      const match = { ...runningMatch(40), ballFlight: flight };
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
      const show = open(match);
      return show.ball.lift;
    };
    const flight = { fromX: -5, fromY: 0, toX: 12, toY: 6, dur: 1, style: 'LOB' as const };
    expect(height({})).toBeLessThan(4);
    expect(height({ ballFlight: { ...flight, t: 0.5 } })).toBeGreaterThan(6);
    expect(height({ ballFlight: { ...flight, t: 1 } })).toBeLessThan(4);
  });
});

describe('the ball in the finished picture', () => {
  /** As much as the interface ever writes while the ball moves. */
  const words: HudLines = {
    score: ['STALKERS 21', 'REAPERS 14', 'Q4 2:31', '3RD & GOAL'],
    headline: 'NASTY REFUSED - THE DEMON REF CANNOT BE BOUGHT',
    detail: 'STALKERS WIN - REAPERS LOST TOO MANY MONSTERS',
    prompts: [
      { button: 'C', text: 'FIND RECEIVERS' },
      { button: 'B', text: 'DROP THE GAS' },
    ],
    meter: null,
  };

  it.each(Object.entries(WINDOWS))('is never covered by anything %s', (_, window) => {
    const { width, height, cover } = window;
    const insets = standInInsets(cover, width);
    const shown = tagged('ball');
    const picture = new Picture(width, height);
    const show = new FootballStage(anyProp(), { home: blockTeam(), away: blockTeam() });
    show.resize(picture, insets);
    const check = (match: MatchView, what: string): void => {
      show.draw(match, () => drawStandInHud(picture, words, insets));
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
  const reds = (show: FootballStage): number[] => spotsOf(show, RED);

  it('is named where it fell', () => {
    const match = quietMatch({ los: 30 });
    const show = open(match);
    show.draw(match);
    expect(reds(show)).toHaveLength(0);
    show.casualties(fallenAt(34, 5), 1 / 60);
    show.draw(match);
    const foot = show.stage.floor.stand(5, 44, show.stage.camera);
    const letters = reds(show);
    expect(letters.length).toBeGreaterThan(30);
    const middle = letters.reduce((sum, at) => sum + (at % 480), 0) / letters.length;
    expect(Math.abs(middle - foot.x)).toBeLessThan(12);
    for (const at of letters) expect(Math.floor(at / 480)).toBeLessThan(foot.y - 20);
  });

  it('keeps the whole name in the picture, at every edge', () => {
    for (const side of [-24, 24]) {
      const match = quietMatch({ los: 30 });
      const show = open(match);
      show.casualties(fallenAt(34, 0), 1 / 60);
      show.draw(match);
      const whole = reds(show).length;
      expect(whole).toBeGreaterThan(30);
      show.casualties(fallenAt(34, side), 1 / 60);
      show.draw(match);
      expect(reds(show)).toHaveLength(whole);
    }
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
