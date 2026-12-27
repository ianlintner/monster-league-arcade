/** The workshop match: an interface that shows what the rules did. */
import { describe, expect, it, vi } from 'vitest';
import { type PlayResult } from '@monster-league/football/sim';
import { emptySnapshot } from '@monster-league/shared-core';
import { Art, makeUi, pickGrid, type ResultState } from '@monster-league/shared-core/ui16';
import { LabMatch, type LabMatchOptions } from './labMatch';

/** A match somebody plays: buttons go in, and what is said comes out. */
class Seat {
  readonly m: LabMatch;
  /** Everything the interface has said, in order. */
  readonly said: string[] = [];
  /** Seconds since the match began. */
  time = 0;
  private readonly ui = makeUi(
    pickGrid(1366, 768, 1),
    new Art(() => Promise.reject(new Error('no pictures here'))),
    { device: 'keys', brand: 'other', player: 0 },
  );

  constructor(o: Partial<LabMatchOptions> = {}, rushed = false) {
    this.m = new LabMatch({
      home: 'reapers',
      away: 'deadskins',
      arena: 'ectoplasm-swamp',
      seed: 7,
      pauseItems: [],
      onHalfTime: (_, go) => go(),
      onFinal: () => undefined,
      ...o,
    });
    if (rushed) this.m.rush();
    else this.m.start();
  }

  get words(): string {
    return this.m.hud.words(this.ui);
  }

  get actions(): string {
    return this.m.hud.actions(this.ui);
  }

  get news(): string {
    return this.m.hud.news();
  }

  run(seconds: number): void {
    for (let f = 0; f < seconds * 30; f++) {
      this.time += 1 / 30;
      this.m.tick(1 / 30);
      this.m.hud.draw(this.ui, 0, 1 / 30);
      if (this.words && this.words !== this.said.at(-1)) this.said.push(this.words);
    }
  }

  until(done: () => boolean, seconds = 60): void {
    for (let n = 0; n < seconds * 10 && !done(); n++) this.run(0.1);
    expect(done(), `after ${seconds} seconds: ${this.words}`).toBe(true);
  }

  private give(change: object): void {
    this.m.hud.input(emptySnapshot());
    this.m.hud.input({ ...emptySnapshot(), ...change });
    this.run(0.1);
  }

  push(x: number, y: number): void {
    this.give({ x, y });
  }

  /** Turn to the page with this card and press its button. */
  choose(title: string): void {
    for (let page = 0; page < 9; page++) {
      const key = this.words.match(new RegExp(`([JKL]) key: ${title}`))?.[1];
      if (key) {
        const button = { J: 'A', K: 'B', L: 'C' }[key]!;
        this.give({ pressed: { ...emptySnapshot().pressed, [button]: true } });
        return;
      }
      this.push(1, 0);
    }
    throw new Error(`no card ${title}: ${this.words}`);
  }

  /** From the plays to the tricks, press one, and back. */
  trick(title: string): void {
    this.push(0, 1);
    this.choose(title);
  }

  huddle(): void {
    this.until(() => this.m.hud.choosing);
  }

  /** Call a play and wait for the next huddle; returns what the engine made of it. */
  play(title: string): PlayResult {
    this.choose(title);
    this.until(() => this.m.session.phase !== 'PRE_SNAP');
    const r = this.m.session.lastResult!;
    this.huddle();
    return r;
  }
}

describe('dirty tricks in a match', () => {
  it('are spent when the play is called, not before, and none of two is forgotten', () => {
    const seat = new Seat();
    seat.huddle();
    seat.trick('Pumpkin Bomb Pass');
    seat.huddle();
    seat.run(1);
    seat.trick('Ghoul Gas');
    seat.run(1);
    expect(seat.words).toContain('6 left, 2 set for this play');
    expect(seat.m.session.nastyLog).toEqual([]);
    const r = seat.play('Quick Slants');
    expect(seat.m.session.nastyLog.map((n) => n.kind)).toEqual(['PUMPKIN_BOMB_PASS', 'GHOUL_GAS']);
    expect(r.effects.active).toEqual(['PUMPKIN_BOMB_PASS', 'GHOUL_GAS']);
    expect(seat.said).toContain('Dirty trick! Pumpkin Bomb Pass.');
    expect(seat.said).toContain('Dirty trick! Ghoul Gas.');
    expect(seat.said.some((w) => w.startsWith('Fizzled'))).toBe(false);
    // in the other half they can be called again, but nobody has set them
    seat.m.session.quarter = 3;
    seat.run(0.1);
    expect(seat.words).toContain('dirty tricks, 6 left.');
  });

  it('say that they fizzled, and are used up all the same', () => {
    const seat = new Seat();
    seat.huddle();
    seat.trick('Pumpkin Bomb Pass');
    seat.run(1);
    expect(seat.play('Inside Gore Run').fizzled).toEqual(['PUMPKIN_BOMB_PASS']);
    expect(seat.said).toContain('Fizzled! Pumpkin Bomb Pass: Not On This Play.');
    if (seat.m.session.possession !== 'home') return;
    seat.push(0, 1);
    expect(seat.words).toContain('Pumpkin Bomb Pass, already used');
  });

  it('can be taken back as long as no play is called', () => {
    const seat = new Seat();
    seat.huddle();
    for (const end of ['set for this play', 'taken back']) {
      seat.trick('Ghoul Gas');
      expect(seat.news).toBe(`Ghoul Gas is ${end}.`);
      seat.run(1);
    }
    expect(seat.play('Quick Slants').effects.active).toEqual([]);
    expect(seat.m.session.nastyLog).toEqual([]);
  });

  it('against the demon ref are refused on the spot, with the reason, and cost nothing', () => {
    const seat = new Seat();
    seat.m.session.ref.kind = 'DEMON_REF';
    seat.huddle();
    seat.trick('Bribe Ref');
    expect(seat.news).toBe('Bribe Ref is refused: the demon ref cannot be bought.');
    seat.run(3);
    seat.push(0, -1);
    expect(seat.words, 'neither trick on the ref can be called').toContain('dirty tricks, 4 left.');
    seat.play('Quick Slants');
    expect(seat.m.session.nastyLog).toEqual([]);
  });

  it('that the rules turn down at the call are announced before the snap', () => {
    const seat = new Seat();
    seat.huddle();
    seat.trick('Bribe Ref');
    seat.run(1);
    // the ref changes after the trick was set
    seat.m.session.ref.kind = 'DEMON_REF';
    seat.choose('Quick Slants');
    seat.run(0.8);
    expect(seat.words).toBe('Refused! Bribe Ref: The Demon Ref Cannot Be Bought.');
    expect(seat.m.session.phase).toBe('PRE_SNAP');
    seat.huddle();
    expect(seat.m.session.nastyLog).toEqual([]);
    expect(seat.said.filter((w) => w.startsWith('Dirty trick!'))).toEqual([]);
  });

  it('stay set when time runs out before a play was called', () => {
    const seat = new Seat();
    seat.huddle();
    seat.trick('Ghoul Gas');
    seat.until(() => seat.words.startsWith('Penalty'));
    seat.huddle();
    seat.run(1);
    expect(seat.words).toContain('1 set for this play');
    expect(seat.play('Quick Slants').effects.active).toEqual(['GHOUL_GAS']);
  });
});

describe('numbers in a match', () => {
  it('tell how far a delay really moved the ball', () => {
    const seat = new Seat();
    seat.huddle();
    seat.m.session.los = 4;
    seat.until(() => seat.words.startsWith('Penalty'));
    expect(seat.words).toBe('Penalty! Delay Of Game: 2 Yards.');
    expect(seat.m.session.los).toBe(2);
    seat.huddle();
    seat.m.session.los = 50;
    seat.until(() => seat.words.startsWith('Penalty'));
    expect(seat.words).toBe('Penalty! Delay Of Game: 5 Yards.');
  });

  /** Both coaches play to the end; every report of the engine is written down on the way. */
  function whole(seed: number): {
    m: LabMatch;
    plays: PlayResult[];
    end: ResultState;
    halves: number;
  } {
    let end: ResultState | null = null;
    const onHalfTime = vi.fn((_: ResultState, go: () => void) => go());
    const m = new LabMatch({
      home: 'reapers',
      away: 'deadskins',
      arena: 'cursed-graveyard',
      seed,
      pauseItems: [],
      onHalfTime,
      onFinal: (s) => (end = s),
    });
    const plays: PlayResult[] = [];
    const snap = m.session.snap.bind(m.session);
    m.session.snap = (o) => {
      const r = snap(o);
      plays.push(r);
      return r;
    };
    m.rush();
    return { m, plays, end: end!, halves: onHalfTime.mock.calls.length };
  }

  it('of a first half the coaches played go on when somebody plays the second one', () => {
    const half = vi.fn<LabMatchOptions['onHalfTime']>();
    const seat = new Seat({ onHalfTime: half }, true);
    expect(half).toHaveBeenCalledTimes(1);
    const [state, go] = half.mock.calls[0]!;
    const { session } = seat.m;
    expect([state.home.score, state.away.score]).toEqual([session.score.home, session.score.away]);
    expect(state.home.score + state.away.score, 'or this test shows nothing').toBeGreaterThan(0);
    seat.run(3);
    expect(seat.said, 'nobody has pressed anything').toEqual([]);
    go();
    seat.huddle();
    expect(seat.said[0]).toMatch(/^Kick off!/);
    expect(seat.m.hud.facts()).toContain('Third quarter, 1:30 left.');
    expect(seat.m.hud.facts()).toContain(`Boneyard Reapers ${state.home.score}`);
    expect(session.half).toBe(2);
  });

  it('add up at the end to what the engine reported, sacks and all', () => {
    let sacks = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const { m, plays, end, halves } = whole(seed);
      expect(end.home.score, `${seed}`).toBe(m.session.score.home);
      expect(end.away.score, `${seed}`).toBe(m.session.score.away);
      expect(end.winner, `${seed}`).toBe(m.session.winner);
      if (m.session.endReason !== 'FORFEIT_BY_CARNAGE') expect(halves).toBe(1);
      const by = Object.fromEntries(end.rows.map((r) => [r.label, r]));
      for (const team of ['home', 'away'] as const) {
        const sum = (...kinds: PlayResult['kind'][]): number =>
          plays
            .filter((r) => r.offense === team && kinds.includes(r.kind))
            .reduce((n, r) => n + r.yards, 0);
        if (m.session.endReason !== 'FORFEIT_BY_CARNAGE') {
          expect(by.RUSHING![team], `${seed}`).toBe(Math.round(sum('RUN')));
          expect(by.PASSING![team], `${seed}`).toBe(Math.round(sum('PASS_COMPLETE', 'SACK')));
        }
        expect(by['TOTAL YARDS']![team]).toBe(by.RUSHING![team] + by.PASSING![team]);
        expect(by.CASUALTIES![team]).toBe(m.session.roster[team].casualties);
      }
      sacks += plays.filter((r) => r.kind === 'SACK').length;
    }
    expect(sacks, 'or this test shows nothing').toBeGreaterThan(10);
  });

  it('are the ones the review worked out by hand for one match', () => {
    const { end } = whole(7);
    const by = Object.fromEntries(end.rows.map((r) => [r.label, r]));
    expect([by.PASSING!.away, by['TOTAL YARDS']!.away]).toEqual([142, 141]);
  });
});

describe('time in a match', () => {
  it('stands still in the pause menu, and the play clock also after a call', () => {
    const seat = new Seat();
    seat.huddle();
    const { session, hud } = seat.m;
    const full = session.playClock;
    seat.run(2);
    const left = session.playClock;
    expect(left).toBeCloseTo(full - 2, 0);
    hud.pause(true);
    seat.run(5);
    expect(session.playClock).toBe(left);
    hud.pause(false);
    seat.huddle();
    seat.choose('Quick Slants');
    const called = session.playClock;
    seat.run(1);
    expect([session.phase, session.playClock], 'a moment to line up').toEqual(['PRE_SNAP', called]);
    hud.pause(true);
    seat.run(5);
    expect(session.phase, 'nobody snaps in a pause').toBe('PRE_SNAP');
    hud.pause(false);
    seat.run(1);
    expect(session.phase).not.toBe('PRE_SNAP');
  });

  it('runs on while a trick is set and taken back', () => {
    const seat = new Seat();
    seat.huddle();
    const { session } = seat.m;
    const [full, start] = [session.playClock, seat.time];
    for (let n = 0; n < 4; n++) {
      seat.trick('Pumpkin Bomb Pass');
      seat.huddle();
    }
    expect(full - session.playClock).toBeCloseTo(seat.time - start, 1);
    expect(full - session.playClock).toBeGreaterThan(1);
  });

  it('may end a half over the play call: the other team has the ball, and tricks set are off', () => {
    const onHalfTime = vi.fn((_: ResultState, go: () => void) => go());
    const seat = new Seat({ onHalfTime });
    seat.huddle();
    seat.trick('Pumpkin Bomb Pass');
    seat.run(1);
    expect(seat.words).toContain('1 set for this play');
    const { session } = seat.m;
    Object.assign(session, { quarter: 2, clock: 0.5, clockRunning: true });
    session.score.home = 6;
    seat.until(() => session.quarter === 3);
    expect(onHalfTime).toHaveBeenCalledTimes(1);
    expect(onHalfTime.mock.calls[0]![0]).toMatchObject({ winner: 'home', tag: 'IN FRONT' });
    seat.huddle();
    expect(session.possession).toBe('away');
    expect(seat.words).toMatch(/^Call a play/);
    expect(seat.words).not.toContain('set for this play');
    seat.play('Bone Crush Base');
    expect(seat.said.filter((w) => w.startsWith('Refused'))).toEqual([]);
    expect(session.nastyLog).toEqual([]);
  });

  it('is named on the bar: kick-off, extra point, or the down', () => {
    const seat = new Seat();
    const { m } = seat;
    expect(m.bar()).toMatchObject({ tab: 'KICKOFF', ball: null, period: '1ST' });
    seat.huddle();
    expect(m.bar()).toMatchObject({ tab: '1ST & 10', ball: 'home' });
    m.session.phase = 'EXTRA_POINT';
    expect(m.bar()).toMatchObject({ tab: 'EXTRA POINT', ball: 'home' });
    m.session.phase = 'COIN_TOSS';
    expect(m.bar()).toMatchObject({ tab: 'KICKOFF', ball: null });
  });
});

describe('the result', () => {
  it('names the winner, who leads at half time, or nobody', () => {
    const { m } = new Seat();
    const of = (home: number, away: number): object => {
      Object.assign(m.session.score, { home, away });
      return m.result('HALF TIME', 'IN FRONT');
    };
    expect(of(7, 3)).toMatchObject({ winner: 'home', tag: 'IN FRONT' });
    expect(of(3, 7)).toMatchObject({ winner: 'away', tag: 'IN FRONT' });
    expect(of(7, 7)).toMatchObject({ winner: null, tag: 'TIE GAME' });
    // who runs out of players loses, whatever the score is
    Object.assign(m.session, { winner: 'away', endReason: 'FORFEIT_BY_CARNAGE' });
    expect(of(7, 3)).toMatchObject({ winner: 'away', tag: 'LAST ONES STANDING' });
  });
});

describe('the arena', () => {
  it('reaches the match, which opens with its name', () => {
    const seat = new Seat({ arena: 'brimstone-hellfire-pit' });
    expect(seat.m.arena).toBe('brimstone-hellfire-pit');
    seat.run(0.5);
    expect(seat.words).toBe('Kick off! Brimstone Hellfire Pit.');
    expect(seat.m.hud.choosing).toBe(false);
    seat.huddle();
    expect(seat.words).toMatch(/^Call a play/);
  });
});

describe('the pause menu', () => {
  it('names only what the buttons do in the game', () => {
    const seat = new Seat();
    seat.huddle();
    seat.m.hud.pause(true);
    expect(seat.actions).toContain(
      'In the match: W key, A key, S key, D key: run. J key: dive. K key: use trick. L key: turbo.',
    );
  });
});
