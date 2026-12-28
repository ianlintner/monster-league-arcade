/** The score bar and the result screen, read from a running match. */
import type { FactionId } from '@monster-league/shared-core';
import {
  clockText,
  downText,
  periodName,
  type BarState,
  type ResultState,
} from '@monster-league/shared-core/ui16';
import type { GameSession, TeamId } from '../sim/index';
import type { MatchStats } from './stats';

type Sides = Readonly<Record<TeamId, FactionId>>;

/** `flash` is how brightly each score shines after new points, 0 to 1. */
export function barOf(
  s: Pick<
    GameSession,
    'score' | 'possession' | 'phase' | 'quarter' | 'clock' | 'down' | 'yardsToGo' | 'los'
  >,
  teams: Sides,
  flash: Partial<Record<TeamId, number>> = {},
): BarState {
  const kicking = s.phase === 'KICKOFF' || s.phase === 'COIN_TOSS';
  return {
    home: { team: teams.home, score: s.score.home, flash: flash.home },
    away: { team: teams.away, score: s.score.away, flash: flash.away },
    ball: kicking ? null : s.possession,
    period: periodName(s.quarter),
    clock: clockText(s.clock),
    tab: tabOf(s, kicking),
  };
}

function tabOf(s: Parameters<typeof barOf>[0], kicking: boolean): string {
  if (kicking) return 'KICKOFF';
  if (s.phase === 'EXTRA_POINT') return 'EXTRA POINT';
  if (s.phase === 'HALFTIME') return 'HALF TIME';
  if (s.phase === 'GAME_OVER') return 'FINAL';
  return downText(s.down, s.yardsToGo, s.los);
}

/** The numbers at half time or at the end. `ahead` is the word for the team in front. */
export function resultOf(
  s: Pick<GameSession, 'score' | 'winner' | 'endReason' | 'roster'>,
  teams: Sides,
  stats: MatchStats,
  title: string,
  ahead: string,
): ResultState {
  const { home, away } = s.score;
  const winner = s.winner ?? (home === away ? null : home > away ? 'home' : 'away');
  const lead = s.endReason === 'FORFEIT_BY_CARNAGE' ? 'LAST ONES STANDING' : ahead;
  return {
    title,
    home: { team: teams.home, score: home },
    away: { team: teams.away, score: away },
    winner,
    tag: winner ? lead : 'TIE GAME',
    rows: [
      ...stats.rows(),
      {
        label: 'CASUALTIES',
        home: s.roster.home.casualties,
        away: s.roster.away.casualties,
        best: 'low',
        skull: true,
      },
    ],
  };
}
