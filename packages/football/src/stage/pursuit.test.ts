/** A run that the match ends by itself is still stopped by somebody. */
import { describe, expect, it } from 'vitest';
import { LivePlay } from '../field/LivePlay';
import { buildLivePlayInput } from '../field/fieldMapper';
import { GameSession } from '../sim/index';
import { Pursuit } from './pursuit';

const FRAME = 1 / 60;

function start(play: string, seed = 7) {
  const session = new GameSession({ seed: 5, homeFaction: 'REAPERS', awayFaction: 'DEADSKINS' });
  session.coinToss('home');
  session.kickoff({ touchback: true });
  session.selectPlays(play, 'BONE_CRUSH_BASE');
  const live = new LivePlay(buildLivePlayInput(session, play, 'BONE_CRUSH_BASE', seed));
  return { live, chase: new Pursuit(live) };
}

/** Where a defender is seen, from the man with the ball. */
const gaps = (live: LivePlay, chase: Pursuit): number[] =>
  live.actors
    .filter(({ side }) => side === 'DEFENSE')
    .map(({ id, x, y }) => {
      const { du, dw } = chase.shift(id);
      return Math.hypot(x + dw - live.carrier.x, y + du - live.carrier.y);
    })
    .sort((a, b) => a - b);

describe('a run up the field', () => {
  it.each(['INSIDE_GORE_RUN', 'COFFIN_SWEEP', 'TOMBSTONE_PLUNGE'])(
    'never ends with nobody near: %s',
    (play) => {
      const { live, chase } = start(play);
      let steps = 0;
      while (live.result().outcome.kind === 'RUNNING' && steps++ < 900) {
        live.command({ steerX: 1, steerY: 0 });
        live.advance();
        chase.update(FRAME, live);
      }
      expect(live.result().outcome.kind).toBe('WHISTLE');
      expect(gaps(live, chase)[0]).toBeLessThan(1.8);
    },
  );

  it('lets nobody jump', () => {
    const { live, chase } = start('INSIDE_GORE_RUN');
    const places = (): number[][] =>
      live.actors.map(({ id, x, y }) => [x + chase.shift(id).dw, y + chase.shift(id).du]);
    let before = places();
    for (let i = 0; i < 400 && live.result().outcome.kind === 'RUNNING'; i++) {
      live.command({ steerX: 1, steerY: 0 });
      live.advance();
      chase.update(FRAME, live);
      const now = places();
      now.forEach(([x, y], n) => {
        expect(Math.hypot(x! - before[n]![0]!, y! - before[n]![1]!)).toBeLessThan(0.45);
      });
      before = now;
    }
  });

  it('is on his own again when he cuts away', () => {
    const { live, chase } = start('INSIDE_GORE_RUN');
    const { end } = chase as unknown as { end: number };
    for (let i = 0; i < 600 && live.carrier.x < end - 3; i++) {
      live.command({ steerX: 1, steerY: 0 });
      live.advance();
      chase.update(FRAME, live);
    }
    const shifted = (): number =>
      Math.max(...live.actors.map(({ id }) => Math.hypot(chase.shift(id).du, chase.shift(id).dw)));
    let before = shifted();
    expect(before).toBeGreaterThan(0.5);
    for (let i = 0; i < 40 && live.result().outcome.kind === 'RUNNING'; i++) {
      live.command({ steerX: 0, steerY: 1 });
      live.advance();
      chase.update(FRAME, live);
      // he needs a few steps to turn away
      if (i > 12) expect(shifted()).toBeLessThanOrEqual(Math.max(0, before - 0.1));
      before = shifted();
    }
  });
});

describe('a pass', () => {
  it('has nobody who knows where it ends', () => {
    const { live, chase } = start('QUICK_SLANTS');
    for (let i = 0; i < 60; i++) {
      live.command({ steerX: 1, steerY: 0 });
      live.advance();
      chase.update(FRAME, live);
    }
    for (const { id } of live.actors) expect(chase.shift(id)).toEqual({ du: 0, dw: 0 });
  });
});
