/** The banners a finished play deserves, told from what the rules engine reported and nothing else. */
import {
  CARNAGE_LIMIT,
  NASTY_INFO,
  type GameSession,
  type NastyKind,
  type NastyRejection,
  type PlayResult,
  type Score,
  type TeamId,
} from '../sim/index';
import type { FactionId } from '@monster-league/shared-core';
import {
  teamLook,
  trickIcon,
  type Banner,
  type BannerKind,
} from '@monster-league/shared-core/ui16';
import { newDowns } from './stats';

export type Teams = Readonly<Record<TeamId, FactionId>>;

/** 5 YARDS, 1 YARD, 2.5 YARDS: a flag near the goal line moves the ball half the way there. */
export function yardText(yards: number): string {
  const n = Number(Math.abs(yards).toFixed(1));
  return `${n} ${n === 1 ? 'YARD' : 'YARDS'}`;
}

/** Why the rules will not have a trick. */
export const REFUSALS: Readonly<Record<NastyRejection, string>> = {
  WRONG_PHASE: 'NOT NOW',
  NO_PLAY_SELECTED: 'CALL A PLAY FIRST',
  ALREADY_USED_THIS_HALF: 'ALREADY USED THIS HALF',
  WRONG_SIDE: 'WRONG SIDE OF THE BALL',
  WRONG_PLAY_TYPE: 'NOT ON THIS PLAY',
  DEMON_REF_PRESENT: 'THE DEMON REF CANNOT BE BOUGHT',
};

const nameOf = (kind: NastyKind): string => NASTY_INFO[kind].name.toUpperCase();

export const refusalNews = (kind: NastyKind, why: NastyRejection, team: FactionId): Banner => ({
  kind: 'trick',
  team,
  words: 'REFUSED!',
  line: `${nameOf(kind)}: ${REFUSALS[why]}`,
  trick: trickIcon(kind),
});

/** `called` are the tricks the engine took for this play: the new lines of its `nastyLog`. */
export function playNews(
  r: PlayResult,
  s: GameSession,
  teams: Teams,
  called: readonly { team: TeamId; kind: NastyKind }[],
): Banner[] {
  const main = headline(r, s, teams);
  return [
    ...called.map(({ team, kind }) => trickNews(kind, r, teams[team])),
    ...casualties(r, s, teams),
    ...r.penalties.map((p) =>
      penaltyNews(
        p.label,
        p.appliedYards ? yardText(p.appliedYards) : 'DECLINED',
        teams[p.against],
      ),
    ),
    ...(main ? [main] : []),
  ];
}

/**
 * The one banner a play gets in a match that goes on quickly: what counts most for it. Points and a
 * ball that changed hands come first, then the fallen, a flag, a trick, and new downs.
 */
export function topNews(
  r: PlayResult,
  s: GameSession,
  teams: Teams,
  called: readonly { team: TeamId; kind: NastyKind }[],
): Banner | null {
  const news = playNews(r, s, teams, called);
  const order: readonly BannerKind[] = ['casualty', 'penalty', 'trick', 'firstDown'];
  const main = news.at(-1);
  if (main && !order.includes(main.kind)) return main;
  for (const kind of order) {
    const found = news.find((banner) => banner.kind === kind);
    if (found) return found;
  }
  return null;
}

/** A play in a word or two, for the spot where it ended: +7, NO GAIN, INCOMPLETE. */
export function playWord(r: PlayResult): string {
  if (r.kind === 'PASS_INCOMPLETE') return 'INCOMPLETE';
  if (r.kind === 'PUNT' || r.kind === 'FIELD_GOAL' || r.kind === 'INTERCEPTION') return '';
  if (r.touchdown || r.safety || r.kind === 'FORFEIT') return '';
  const yards = Math.round(r.yards);
  if (r.kind === 'SACK') return yards < 0 ? `SACK ${yards}` : 'SACK';
  return yards > 0 ? `+${yards}` : yards < 0 ? `${yards}` : 'NO GAIN';
}

/** The kick after a touchdown; its own point is in the score already. */
export function extraPointNews(good: boolean, by: TeamId, score: Score, teams: Teams): Banner {
  if (!good)
    return { kind: 'fumble', team: teams[by], words: 'NO GOOD!', line: 'EXTRA POINT MISSED' };
  return {
    kind: 'goal',
    team: teams[by],
    words: 'EXTRA POINT!',
    line: scoreLine(by, score, teams),
  };
}

const scoreLine = (by: TeamId, score: Score, teams: Teams): string =>
  `${teamLook(teams[by]).name} ${score[by]} - ${score[by === 'home' ? 'away' : 'home']}`;

export const penaltyNews = (label: string, distance: string, team: FactionId): Banner => ({
  kind: 'penalty',
  team,
  line: `${label.replace(/!$/, '').toUpperCase()}: ${distance}`,
});

function trickNews(kind: NastyKind, r: PlayResult, team: FactionId): Banner {
  const about = (line: string, words?: string): Banner => ({
    kind: 'trick',
    team,
    words,
    line,
    trick: trickIcon(kind),
  });
  if (r.fizzled.includes(kind)) return about(`${nameOf(kind)}: NOT ON THIS PLAY`, 'FIZZLED!');
  if (kind !== 'KILL_REF') return about(nameOf(kind));
  return r.refKilled
    ? about('THE DEMON REF TAKES OVER', 'REF SLAIN!')
    : about(nameOf(kind), 'HE GOT AWAY!');
}

function casualties(r: PlayResult, s: GameSession, teams: Teams): Banner[] {
  return (['home', 'away'] as const).flatMap((id): Banner[] => {
    const names = r.casualties.filter((c) => c.team === id).map((c) => c.name.toUpperCase());
    if (!names.length) return [];
    const line = names.length > 2 ? `${names.length} PLAYERS` : names.join(' & ');
    const skulls = { lost: s.roster[id].casualties, limit: CARNAGE_LIMIT };
    return [{ kind: 'casualty', team: teams[id], line, skulls }];
  });
}

/** Points, a ball that changed hands, or new downs. Most plays have none of them. */
function headline(r: PlayResult, s: GameSession, teams: Teams): Banner | null {
  const by = r.scoringTeam;
  if (by) {
    const line = scoreLine(by, s.score, teams);
    if (r.touchdown) return { kind: 'touchdown', team: teams[by], line };
    const words = r.safety ? 'SAFETY!' : 'FIELD GOAL!';
    return { kind: 'goal', team: teams[by], words, line };
  }
  if (r.kind === 'FORFEIT' || r.kind === 'PUNT') return null;
  const team = teams[s.possession];
  if (r.turnover) {
    const words = r.turnoverOnDowns
      ? 'STOPPED!'
      : r.kind === 'INTERCEPTION'
        ? 'PICKED OFF!'
        : r.kind === 'FIELD_GOAL' && !r.fumble
          ? 'NO GOOD!'
          : undefined;
    return { kind: 'fumble', team, words, line: `${teamLook(team).nick} BALL` };
  }
  // the one who caught the pass dropped it again, and it came back
  if (r.kind === 'INTERCEPTION')
    return { kind: 'fumble', team, words: 'GOT IT BACK!', line: `${teamLook(team).nick} BALL` };
  if (!newDowns(r)) return null;
  const line = r.firstDown ? yardText(Math.round(r.yards)) : 'BY PENALTY';
  return { kind: 'firstDown', team, line };
}
