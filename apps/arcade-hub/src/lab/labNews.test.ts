/** The banners after a play say what the rules engine did: how far, for whom, and with which trick. */
import { describe, expect, it } from 'vitest';
import {
  DEFENSE_PLAYS,
  GameSession,
  type NastyKind,
  type PlayResult,
  type SnapOptions,
} from '@monster-league/football/sim';
import type { Banner } from '@monster-league/shared-core/ui16';
import { extraPointNews, playNews, refusalNews, yardText } from './labNews';

const TEAMS = { home: 'reapers', away: 'deadskins' } as const;

interface Play {
  play?: string;
  tricks?: NastyKind[];
  los?: number;
  down?: number;
  toGo?: number;
  force?: SnapOptions['force'];
  before?: (s: GameSession) => void;
}
/** One real play of the home team; returns what the engine reported and the banners about it. */
function news(p: Play): { r: PlayResult; s: GameSession; news: Banner[]; lines: string[] } {
  const s = new GameSession({ seed: 7 });
  s.coinToss('home');
  s.kickoff({ touchback: true });
  Object.assign(s, { los: p.los ?? 50, down: p.down ?? 1, yardsToGo: p.toGo ?? 10 });
  s.selectPlays(p.play ?? 'INSIDE_GORE_RUN', Object.keys(DEFENSE_PLAYS)[0]!);
  p.before?.(s);
  const before = s.nastyLog.length;
  for (const kind of p.tricks ?? []) s.callNasty('home', kind);
  const r = s.snap({ force: { fumble: false, tackleDamage: 0, ...p.force } });
  const list = playNews(r, s, TEAMS, s.nastyLog.slice(before));
  return { r, s, news: list, lines: list.map((b) => `${b.words ?? b.kind}: ${b.line}`) };
}

describe('how far', () => {
  it('is said to a tenth of a yard, and one yard is one yard', () => {
    expect([5, 1, 2.5, -7, 0.625, 12.04].map(yardText)).toEqual([
      '5 YARDS',
      '1 YARD',
      '2.5 YARDS',
      '7 YARDS',
      '0.6 YARDS',
      '12 YARDS',
    ]);
  });
});

describe('the kick after a touchdown', () => {
  it('is good, with the new score, or missed', () => {
    const score = { home: 7, away: 3 };
    expect(extraPointNews(true, 'home', score, TEAMS)).toEqual({
      kind: 'goal',
      team: 'reapers',
      words: 'EXTRA POINT!',
      line: 'BONEYARD REAPERS 7 - 3',
    });
    expect(extraPointNews(true, 'away', score, TEAMS).line).toBe('FESTER VALLEY STIFFS 3 - 7');
    expect(extraPointNews(false, 'away', score, TEAMS)).toMatchObject({
      team: 'deadskins',
      words: 'NO GOOD!',
      line: 'EXTRA POINT MISSED',
    });
  });
});

describe('flags', () => {
  it('announce the distance the ball was really moved back', () => {
    // the ref is bought by the other team, so the flag is against the one with the ball
    const bought = (s: GameSession): void => void s.callNasty('away', 'BRIBE_REF');
    const far = news({ force: { yards: 2 }, before: bought });
    const flag = far.r.penalties[0]!;
    expect(flag.appliedYards).toBe(flag.yards);
    expect(far.lines.at(-1)).toContain(`: ${flag.yards} YARDS`);
    const near = news({ los: 2, force: { yards: 2 }, before: bought });
    expect(near.r.penalties[0]!.appliedYards).toBe(2);
    expect(near.lines.at(-1)).toMatch(/^penalty: [A-Z ]+: 2 YARDS$/);
    expect(near.news.at(-1)!.team).toBe('reapers');
  });

  it('are declined when points were scored', () => {
    const { r, lines } = news({ los: 95, tricks: ['BRIBE_REF'], force: { yards: 9 } });
    expect(r.penalties).toHaveLength(1);
    expect(r.penalties[0]!.appliedYards).toBe(0);
    expect(lines.filter((l) => l.startsWith('penalty'))).toEqual([
      expect.stringContaining(': DECLINED'),
    ]);
    expect(lines.at(-1)).toBe('touchdown: BONEYARD REAPERS 6 - 0');
  });

  it('are all told when one play brings two', () => {
    const { r, lines } = news({
      tricks: ['KILL_REF'],
      force: { yards: 2, refKilled: true },
      before: (s) => {
        s.callNasty('away', 'BRIBE_REF');
        // the fall of the old ref ends the bribe, so the second flag needs a new one
        const end = s.ref.endPlay.bind(s.ref);
        s.ref.endPlay = (rng, killed) => {
          const out = end(rng, killed);
          return [...out, { ...out[0]!, label: 'Excessive Whining!' }];
        };
      },
    });
    expect(r.penalties).toHaveLength(2);
    expect(lines.filter((l) => l.startsWith('penalty'))).toEqual([
      'penalty: REF BASHING: 5 YARDS',
      'penalty: EXCESSIVE WHINING: 5 YARDS',
    ]);
  });
});

describe('tricks', () => {
  it('that do nothing on this play are said to have fizzled', () => {
    const { r, news: list } = news({
      tricks: ['PUMPKIN_BOMB_PASS', 'GHOUL_GAS'],
      force: { yards: 2 },
    });
    expect(r.fizzled).toEqual(['PUMPKIN_BOMB_PASS']);
    expect(list).toMatchObject([
      { kind: 'trick', words: 'FIZZLED!', line: 'PUMPKIN BOMB PASS: NOT ON THIS PLAY', trick: 0 },
      { kind: 'trick', team: 'reapers', line: 'GHOUL GAS', trick: 3 },
    ]);
    expect(list[1]!.words).toBeUndefined();
  });

  it('against the ref tell how the hunt ended', () => {
    const slain = news({ tricks: ['KILL_REF'], force: { yards: 2, refKilled: true } });
    expect(slain.lines[0]).toBe('REF SLAIN!: THE DEMON REF TAKES OVER');
    const away = news({ tricks: ['KILL_REF'], force: { yards: 2, refKilled: false } });
    expect(away.lines[0]).toBe('HE GOT AWAY!: KILL REF');
  });

  it('that the rules refuse come with the reason', () => {
    expect(refusalNews('BRIBE_REF', 'DEMON_REF_PRESENT', 'reapers')).toEqual({
      kind: 'trick',
      team: 'reapers',
      words: 'REFUSED!',
      line: 'BRIBE REF: THE DEMON REF CANNOT BE BOUGHT',
      trick: 7,
    });
  });
});

describe('the end of a play', () => {
  const PASS = 'QUICK_SLANTS';
  const flag =
    (yards: number): Play['before'] =>
    (s) => {
      s.ref.endPlay = () => [
        { kind: 'BRIBE', against: 'away', yards, label: 'Excessive Whining!', text: '' },
      ];
    };
  it.each<[string, Play, string, string]>([
    [
      'a touchdown',
      { los: 95, force: { yards: 9 } },
      'reapers',
      'touchdown: BONEYARD REAPERS 6 - 0',
    ],
    [
      'a safety, for the other team',
      { los: 3, force: { yards: -5 } },
      'deadskins',
      'SAFETY!: FESTER VALLEY STIFFS 2 - 0',
    ],
    [
      'a field goal',
      { play: 'FIELD_GOAL', los: 80, force: { fieldGoalGood: true } },
      'reapers',
      'FIELD GOAL!: BONEYARD REAPERS 3 - 0',
    ],
    [
      'a missed one',
      { play: 'FIELD_GOAL', los: 80, force: { fieldGoalGood: false } },
      'deadskins',
      'NO GOOD!: STIFFS BALL',
    ],
    ['a lost fumble', { force: { yards: 2, fumble: true } }, 'deadskins', 'fumble: STIFFS BALL'],
    [
      'an interception',
      { play: PASS, force: { sacked: false, complete: false, intercepted: true, yards: 9 } },
      'deadskins',
      'PICKED OFF!: STIFFS BALL',
    ],
    [
      'a fourth down that failed',
      { down: 4, force: { yards: 2 } },
      'deadskins',
      'STOPPED!: STIFFS BALL',
    ],
    ['new downs', { force: { yards: 12 } }, 'reapers', 'firstDown: 12 YARDS'],
    [
      'new downs by a flag',
      { toGo: 6, force: { yards: 2 }, before: flag(5) },
      'reapers',
      'firstDown: BY PENALTY',
    ],
  ])('tells %s', (_, play, team, line) => {
    const got = news(play);
    expect(got.lines.at(-1)).toBe(line);
    expect(got.news.at(-1)!.team).toBe(team);
  });

  it.each<[string, Play]>([
    ['a short run', { force: { yards: 2 } }],
    [
      'an incomplete pass',
      { play: PASS, force: { sacked: false, complete: false, intercepted: false } },
    ],
    ['a punt', { play: 'PUNT' }],
  ])('says nothing about %s', (_, play) => {
    const { lines } = news(play);
    expect(lines).toEqual([]);
  });

  it('knows who has the ball when the one who caught it is blown up', () => {
    const { r, s, lines } = news({
      play: PASS,
      tricks: ['PUMPKIN_BOMB_PASS'],
      force: { sacked: false, complete: false, intercepted: true, yards: 9 },
      before: ({ roster }) => roster.away.active.forEach((p) => (p.currentHp = 1)),
    });
    expect(r).toMatchObject({ kind: 'INTERCEPTION', fumble: true, turnover: false });
    expect(s.possession).toBe('home');
    expect(lines.at(-1)).toBe('GOT IT BACK!: REAPERS BALL');
  });

  it('names everybody who fell, team by team', () => {
    const hits = (n: number): Play => ({
      play: PASS,
      force: { sacked: false, complete: false, intercepted: false },
      before: (s) => {
        const snap = s.snap.bind(s);
        const slots = ['DL1', 'LB1', 'DB1'] as const;
        const hazards = slots.slice(0, n).map((slot) => ({
          team: 'away' as const,
          side: 'DEFENSE' as const,
          slot,
          amount: 999,
        }));
        s.snap = (o) => snap({ ...o, hazards });
      },
    });
    const one = news(hits(1));
    expect(one.news[0]).toMatchObject({
      kind: 'casualty',
      team: 'deadskins',
      skulls: { lost: 1, limit: 4 },
    });
    expect(one.lines[0]).toBe(`casualty: ${one.r.casualties[0]!.name.toUpperCase()}`);
    const two = news(hits(2));
    expect(two.news[0]!.line).toBe(two.r.casualties.map((c) => c.name.toUpperCase()).join(' & '));
    const three = news(hits(3));
    expect(three.lines[0]).toBe('casualty: 3 PLAYERS');
    expect(three.news[0]!.skulls).toEqual({ lost: 3, limit: 4 });
  });
});
