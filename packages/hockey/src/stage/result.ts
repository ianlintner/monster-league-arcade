/** The end of a hockey match in words and in numbers. */
import { teamLook, type ResultState, type StatRow } from '@monster-league/shared-core/ui16';
import { otherTeam, type MatchState, type TeamId } from '../sim/types';

const factionOf = ({ cfg }: MatchState, team: TeamId) =>
  team === 'home' ? cfg.homeFaction : cfg.awayFaction;

/** The final score, and why it ended like that when the score alone does not say it. */
export function verdict(match: MatchState): string {
  const { winner, endReason, shootout, stats } = match;
  if (!winner) return `${stats.goals.home} - ${stats.goals.away}`;
  const loser = otherTeam(winner);
  if (endReason === 'CARNAGE') {
    return `${teamLook(factionOf(match, loser)).nick} HAD TOO MANY PENALTIES`;
  }
  const score = `${stats.goals[winner]} - ${stats.goals[loser]}`;
  if (endReason !== 'SHOOTOUT' || !shootout) return score;
  return `${score}   SHOOTOUT ${shootout[winner]} - ${shootout[loser]}`;
}

function tagOf({ winner, endReason, shootout }: MatchState): string {
  if (!winner) return 'TIE GAME';
  if (endReason === 'CARNAGE') return 'WINS BY FORFEIT';
  if (endReason !== 'SHOOTOUT' || !shootout) return 'WINNER';
  return `SHOOTOUT ${shootout[winner]} - ${shootout[otherTeam(winner)]}`;
}

export function resultOf(match: MatchState): ResultState {
  const { stats, winner } = match;
  const row = (
    label: string,
    of: Readonly<Record<TeamId, number>>,
    best: StatRow['best'] = 'high',
  ): StatRow => ({ label, home: of.home, away: of.away, best });
  const side = (team: TeamId) => ({ team: factionOf(match, team), score: stats.goals[team] });
  return {
    title: 'FINAL SCORE',
    home: side('home'),
    away: side('away'),
    winner,
    tag: tagOf(match),
    rows: [
      row('SHOTS', stats.shots),
      row('SAVES', stats.saves),
      row('FACE-OFFS', stats.faceoffsWon),
      row('CHECKS', stats.checks),
      row('PENALTIES', stats.penalties, 'low'),
    ],
  };
}
