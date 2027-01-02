/** One banner for a whistle: what counts most in the play. Small plays get none, only a word. */
import { describe, expect, it } from 'vitest';
import { DEFENSE_PLAYS, GameSession, type PlayResult } from '../sim/index';
import { barOf, resultOf } from './bar';
import { playNews, playWord, topNews } from './news';
import { MatchStats } from './stats';

const TEAMS = { home: 'reapers', away: 'deadskins' } as const;

function session(change: Partial<GameSession> = {}): GameSession {
  const s = new GameSession({ seed: 7 });
  s.coinToss('home');
  s.kickoff({ touchback: true });
  return Object.assign(s, { los: 50, down: 1, yardsToGo: 10 }, change);
}

/** One real run of the home team, with a different ending written into what the engine reported. */
function played(change: Partial<PlayResult> = {}): { r: PlayResult; s: GameSession } {
  const s = session();
  s.selectPlays('INSIDE_GORE_RUN', Object.keys(DEFENSE_PLAYS)[0]!);
  const r = s.snap({ force: { fumble: false, tackleDamage: 0, yards: 3 } });
  return { r: { ...r, ...change }, s };
}
const top = (change: Partial<PlayResult>): string | undefined => {
  const { r, s } = played(change);
  const news = topNews(r, s, TEAMS, []);
  return news ? (news.words ?? news.kind) : undefined;
};

const FALLEN = [{ team: 'away', name: 'Lurch' }] as unknown as PlayResult['casualties'];
const FLAG = [
  { against: 'home', label: 'Ref Bashing!', appliedYards: 5, yards: 5 },
] as unknown as PlayResult['penalties'];

describe('the banner of a whistle', () => {
  it('is the most important of all that the play brought', () => {
    const everything = { firstDown: true, casualties: FALLEN, penalties: FLAG };
    expect(top({ ...everything, touchdown: true, scoringTeam: 'home' })).toBe('touchdown');
    expect(top({ ...everything, turnover: true, fumble: true })).toBe('fumble');
    expect(top(everything)).toBe('casualty');
    expect(top({ firstDown: true, penalties: FLAG })).toBe('penalty');
    expect(top({ firstDown: true })).toBe('firstDown');
  });

  it('is one that the long version has as well, word for word', () => {
    const { r, s } = played({ firstDown: true, casualties: FALLEN, penalties: FLAG });
    expect(playNews(r, s, TEAMS, [])).toContainEqual(topNews(r, s, TEAMS, []));
  });

  it('is left out for a play that brought nothing of it', () => {
    expect(top({})).toBeUndefined();
  });
});

describe('the word where a play ended', () => {
  it.each([
    [{ yards: 7.4 }, '+7'],
    [{ yards: -2.6 }, '-3'],
    [{ yards: 0.2 }, 'NO GAIN'],
    [{ kind: 'PASS_INCOMPLETE', yards: 0 }, 'INCOMPLETE'],
    [{ kind: 'SACK', yards: -6 }, 'SACK -6'],
    // a banner says these
    [{ touchdown: true, yards: 30 }, ''],
    [{ kind: 'INTERCEPTION', yards: 0 }, ''],
    [{ kind: 'PUNT', yards: 40 }, ''],
  ] as const)('%o is %s', (change, word) => {
    expect(playWord(played(change as Partial<PlayResult>).r)).toBe(word);
  });
});

describe('the score bar', () => {
  const tab = (change: Partial<GameSession>): string | undefined =>
    barOf(session(change), TEAMS).tab;

  it('names the down, or what is done instead of playing one', () => {
    expect(tab({ down: 3, yardsToGo: 6 })).toBe('3RD & 6');
    expect(tab({ down: 1, yardsToGo: 10, los: 95 })).toBe('1ST & GOAL');
    expect(tab({ phase: 'KICKOFF' })).toBe('KICKOFF');
    expect(tab({ phase: 'EXTRA_POINT' })).toBe('EXTRA POINT');
    expect(tab({ phase: 'GAME_OVER' })).toBe('FINAL');
  });

  it('marks who has the ball, but nobody before a kick-off', () => {
    expect(barOf(session({ possession: 'away' }), TEAMS).ball).toBe('away');
    expect(barOf(session({ phase: 'KICKOFF' }), TEAMS).ball).toBeNull();
  });
});

describe('the final numbers', () => {
  const end = (change: Partial<GameSession>) =>
    resultOf(session(change), TEAMS, new MatchStats(), 'FINAL SCORE', 'WINNER');

  it('explain a match that ended with too many casualties, whatever the score says', () => {
    const result = end({
      score: { home: 21, away: 0 },
      winner: 'away',
      endReason: 'FORFEIT_BY_CARNAGE',
    });
    expect(result).toMatchObject({ winner: 'away', tag: 'LAST ONES STANDING' });
  });

  it('call a tie a tie', () => {
    expect(end({ score: { home: 14, away: 14 } })).toMatchObject({ winner: null, tag: 'TIE GAME' });
  });
});
