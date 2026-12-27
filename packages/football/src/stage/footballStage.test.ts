import { describe, expect, it } from 'vitest';
import { projectToScreen } from '@monster-league/shared-core';
import { Picture, RINGS, toPicture } from '@monster-league/shared-core/stage';
import { FootballStage } from './footballStage';
import type { MatchView } from './matchView';
import { anyProp, blockTeam, quietMatch, runningMatch } from './testMatch';

const RED = toPicture(0xff2449);

/** Where in the picture a colour shows, as pixel numbers. */
const spotsOf = ({ stage: { picture } }: FootballStage, colour: number): number[] =>
  [...picture.pixels.keys()].filter((at) => picture.pixels[at] === colour);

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
      show.draw(match);
      show.casualties(fallenAt(34, 0), 1 / 60);
      const whole = reds(show).length;
      show.draw(match);
      show.casualties(fallenAt(34, side), 1 / 60);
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
