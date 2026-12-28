import { describe, expect, it } from 'vitest';
import type { LiveActorState } from '../field/LivePlay';
import { Airborne } from './airborne';
import { BallTrack } from './ballTrack';
import type { MatchView } from './matchView';
import { runningMatch } from './testMatch';

const LOS = 40;
const LINE = LOS + 10;
const FRAME = 1 / 60;
type Places = Readonly<Record<string, readonly [x: number, y: number]>>;

/** Out of the way of every throw. */
const FAR_OFF: Places = {
  'away-DL1': [-9, -20],
  'away-DL2': [-9, 20],
  'away-DL3': [-9, 23],
  'away-LB1': [30, -20],
  'away-LB2': [8, -12],
  'away-DB1': [16, 10],
  'away-DB2': [22, 4],
};

/** A throw to the receiver called A, who runs to the right, 12 yards down the field. */
function thrown(places: Places = {}, style: 'LOB' | 'BULLET' = 'LOB') {
  const match = runningMatch(LOS);
  const { actors } = match.live!;
  const put = (id: string, change: Partial<LiveActorState>): void => {
    Object.assign(
      actors.find((actor) => actor.id === id)!,
      change,
    );
  };
  put('home-QB', { x: -6, y: 0 });
  put('home-WR/TE', { x: 12, y: 4, vx: 1, vy: 7 });
  for (const [id, [x, y]] of Object.entries({ ...FAR_OFF, ...places })) put(id, { x, y });
  const flight = { fromX: -6, fromY: 0, toX: 12, toY: 4, t: 0, dur: 1.4, style };
  const view = { ...match, ballFlight: flight as NonNullable<MatchView['ballFlight']> };
  return { view, flight, actors, air: new Airborne(view) };
}
/** Every sixtieth of a second from the hand to a while after the whistle. */
function* film({ flight, air }: ReturnType<typeof thrown>, after = 1): Generator<number> {
  for (; flight.t < flight.dur; flight.t += FRAME) {
    air.update(FRAME, flight);
    yield flight.t;
  }
  for (let t = 0; t < after; t += FRAME) {
    air.update(FRAME, null);
    yield flight.dur + t;
  }
}

describe('a throw that is caught', () => {
  it('has the receiver run on, turn and be back where the ball comes down', () => {
    const play = thrown();
    const seen: number[] = [];
    for (const _ of film(play)) {
      const { du, dw } = play.air.shift('home-WR/TE');
      seen.push(Math.hypot(du, dw));
    }
    expect(seen[0]).toBe(0);
    expect(Math.max(...seen)).toBeGreaterThan(1);
    expect(seen.at(-1)).toBeCloseTo(0);
    expect(play.air.touched).toBe(false);
    expect(play.air.tipped).toBeNull();
  });

  it('brings defenders to him, one of them near enough for the tackle', () => {
    const play = thrown();
    for (const _ of film(play));
    const gaps = play.actors
      .filter(({ side }) => side === 'DEFENSE')
      .map(({ id, x, y }) => {
        const { du, dw } = play.air.shift(id);
        const before = Math.hypot(x - 12, y - 4);
        const now = Math.hypot(x + dw - 12, y + du - 4);
        expect(now, id).toBeLessThanOrEqual(before + 0.001);
        return now;
      });
    expect(Math.min(...gaps)).toBeLessThan(1.5);
  });

  it('leaves alone who blocks, and moves nobody faster than a player can run', () => {
    const play = thrown();
    play.actors.filter(({ id }) => /OL|DL/.test(id)).forEach((one) => (one.engaged = true));
    const air = new Airborne(play.view);
    const last = new Map<string, { du: number; dw: number }>();
    for (const _ of film({ ...play, air })) {
      for (const { id } of play.actors) {
        const now = air.shift(id);
        const before = last.get(id) ?? now;
        const pace = Math.hypot(now.du - before.du, now.dw - before.dw) / FRAME;
        expect(pace, id).toBeLessThan(9.5);
        if (/OL|DL/.test(id)) expect(now).toEqual({ du: 0, dw: 0 });
        last.set(id, now);
      }
    }
  });
});

describe('a throw that a defender gets', () => {
  // right on the way of the ball, a third of it behind him
  const PICKED: Places = { 'away-LB2': [0, 1.9] };

  it('ends in his hands as it passes him, low enough for them', () => {
    const play = thrown(PICKED);
    const track = new BallTrack();
    let highest = 0;
    for (const t of film(play)) {
      if (!play.air.touched) {
        track.update(FRAME, play.view, LINE, null, false, 0, play.air);
        highest = Math.max(highest, track.place.lift);
        expect(play.air.thief).toBeNull();
        continue;
      }
      expect(play.air.thief).toBe('away-LB2');
      expect(t).toBeLessThan(0.6);
      break;
    }
    expect(highest).toBeLessThan(3.4);
    const { du, dw } = play.air.shift('away-LB2');
    expect(Math.abs(1.9 + du - track.place.u)).toBeLessThan(0.7);
    expect(Math.abs(LINE + dw - track.place.w)).toBeLessThan(0.7);
  });

  it('is run back until the whistle, with the others after him', () => {
    const play = thrown(PICKED);
    for (const _ of film(play));
    const { dw } = play.air.shift('away-LB2');
    expect(dw).toBeLessThan(-3);
    const receiver = play.air.shift('home-WR/TE');
    expect(receiver.dw).toBeLessThan(-3);
  });
});

describe('a throw that a defender knocks down', () => {
  it('falls to the grass beside him and stays there', () => {
    const play = thrown({ 'away-LB2': [0, 2.9] });
    const lifts: number[] = [];
    for (const _ of film(play)) {
      expect(play.air.thief).toBeNull();
      if (play.air.touched) lifts.push(play.air.tipped!.lift);
    }
    expect(lifts[0]).toBeGreaterThan(2);
    expect(play.air.tipped).toMatchObject({ how: 'lying', lift: 0 });
    expect(Math.abs(play.air.tipped!.w - LINE)).toBeLessThan(3);
  });
});
