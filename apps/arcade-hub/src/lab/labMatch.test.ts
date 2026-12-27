/** The workshop match: real plays on real cards, and an interface that shows what the rules did. */
import { describe, expect, it, vi } from 'vitest';
import {
  DEFENSE_FORMATIONS,
  DEFENSE_PLAYS,
  NASTY_INFO,
  OFFENSE_FORMATIONS,
  OFFENSE_PLAYS,
  type PlayResult,
} from '@monster-league/football/sim';
import { emptySnapshot } from '@monster-league/shared-core';
import {
  Art,
  defenseChoices,
  makeUi,
  offenseChoices,
  pickGrid,
  trickChoices,
  type ResultState,
} from '@monster-league/shared-core/ui16';
import { LabMatch, type LabMatchOptions } from './labMatch';

describe('cards from the real playbook', () => {
  const offense = offenseChoices(Object.values(OFFENSE_PLAYS), OFFENSE_FORMATIONS);
  const defense = defenseChoices(Object.values(DEFENSE_PLAYS), DEFENSE_FORMATIONS);

  it('offers every play, three to a page, with run, short and deep under the same thumb', () => {
    expect(offense.slice(18).map((c) => c.card.tag)).toEqual(['PUNT', 'FIELD GOAL']);
    expect(defense).toHaveLength(Object.keys(DEFENSE_PLAYS).length);
    expect(new Set(offense.map((c) => c.id))).toEqual(new Set(Object.keys(OFFENSE_PLAYS)));
    expect(new Set(defense.map((c) => c.id))).toEqual(new Set(Object.keys(DEFENSE_PLAYS)));
    offense
      .slice(0, 18)
      .forEach((c, i) => expect(c.card.tag, c.id).toBe(['RUN', 'SHORT', 'DEEP'][i % 3]));
    expect(offense.slice(0, 3).map((c) => c.card.title)).toEqual([
      'INSIDE GORE RUN',
      'QUICK SLANTS',
      'POST CORNER',
    ]);
  });

  it('draws our seven where they line up and the paths they run, and claims nothing about the others', () => {
    for (const { id, card } of offense) {
      const play = OFFENSE_PLAYS[id]!;
      expect(card.chalk!.ours, id).toEqual(
        Object.values(OFFENSE_FORMATIONS[play.formation]!.positions),
      );
      expect(card.chalk!.theirs, id).toBeNull();
      const arrows = card.chalk!.routes.filter((r) => r.head);
      if (play.kind === 'PASS')
        expect(
          arrows
            .map((r) => r.button)
            .filter(Boolean)
            .sort(),
          id,
        ).toEqual(Object.keys(play.receivers).sort());
      else expect(arrows, id).toHaveLength(1);
      for (const r of arrows) {
        const last = r.points[r.points.length - 1]!;
        const slot = r.button ? play.receivers[r.button]! : play.carrier;
        if (play.kind === 'RUN' || play.kind === 'PASS')
          expect(last, id).toEqual(play.assignments[slot].route.at(-1));
      }
    }
    for (const { id, card } of defense) {
      const { formation } = DEFENSE_PLAYS[id]!;
      expect(card.chalk!.ours, id).toEqual(Object.values(DEFENSE_FORMATIONS[formation]!.positions));
      expect(card.chalk!.theirs, id).toBeNull();
    }
  });

  it('has a picture and the whole sentence for every dirty trick', () => {
    const tricks = trickChoices(Object.values(NASTY_INFO), (k) =>
      k === 'KILL_REF' ? 'used' : 'free',
    );
    expect(tricks.map((t) => t.card.trick!.icon).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(tricks.map((t) => t.card.trick!.blurb)).toEqual(
      Object.values(NASTY_INFO).map((n) => n.blurb),
    );
    expect(tricks.filter((t) => t.card.trick!.state === 'used').map((t) => t.id)).toEqual([
      'KILL_REF',
    ]);
  });
});

/** A match somebody plays: buttons go in, and what is said comes out. */
class Seat {
  readonly m: LabMatch;
  /** Everything the interface has said, in order. */
  readonly said: string[] = [];
  private readonly ui = makeUi(
    pickGrid(1366, 768, 1),
    new Art(() => Promise.reject(new Error('no pictures here'))),
    { device: 'keys', brand: 'other', player: 0 },
  );

  constructor(o: Partial<LabMatchOptions> = {}) {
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
    this.m.start();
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
      coached: true,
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
    m.start();
    m.simulate(() => end !== null);
    return { m, plays, end: end!, halves: onHalfTime.mock.calls.length };
  }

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
