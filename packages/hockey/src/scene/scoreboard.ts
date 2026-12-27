/**
 * Score, clock and banner text shared by the canvas HUD and the DOM scorebug.
 * Both displays read `scoreSnapshot(match)` so they can never disagree.
 */
import { isOpeningRush } from '../sim/pace';
import type { MatchState } from '../sim/types';

/** The single displayed state the DOM scorebug and the canvas HUD both read. */
export interface ScoreSnapshot {
  home: number;
  away: number;
  period: number;
  /** `MM:SS`, rounded up so a fresh 60 s period reads 01:00 in both displays. */
  clock: string;
  phase: string;
}

/** Final scoreboard data for the results screen. */
export interface MatchResult {
  /** Goals in the three periods; a shootout's are only in `shootout`. */
  home: number;
  away: number;
  winner: 'home' | 'away' | null;
  reason: string;
  shootout: MatchState['shootout'];
}

export function matchResult(m: MatchState): MatchResult {
  return {
    home: m.stats.goals.home,
    away: m.stats.goals.away,
    winner: m.winner,
    reason: m.endReason ?? 'SCORE',
    shootout: m.shootout,
  };
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function scoreSnapshot(m: MatchState): ScoreSnapshot {
  return {
    home: m.stats.goals.home,
    away: m.stats.goals.away,
    period: m.period,
    clock: formatClock(m.clock),
    phase: m.phase,
  };
}

/** Text that changes only when a displayed value changes. */
export function scoreKey(s: ScoreSnapshot): string {
  return `${s.home}/${s.away}/${s.period}/${s.clock}`;
}

/** The state of play in the canvas HUD. */
export function playLabel(m: MatchState): string {
  return m.phase === 'PLAY' && isOpeningRush(m) ? 'OPENING RUSH' : m.phase;
}

/** Final banner text from the sim's own winner (a carnage forfeit can disagree with the tally). */
export function finalBanner(m: MatchState): string {
  const score = `${m.stats.goals.home} - ${m.stats.goals.away}`;
  const who = (t: 'home' | 'away'): string => (t === 'home' ? 'HOME WINS' : 'AWAY WINS');
  if (m.endReason === 'CARNAGE' && m.winner) return `FINAL  ${score}\n${who(m.winner)} ON CARNAGE`;
  if (m.endReason === 'SHOOTOUT' && m.shootout && m.winner)
    return `FINAL  ${score}\n${who(m.winner)} IN A SHOOTOUT`;
  if (m.winner === null) return `FINAL  ${score}\nTIE GAME`;
  return `FINAL  ${score}\n${who(m.winner)}`;
}

export function bannerText(m: MatchState): string {
  switch (m.phase) {
    case 'FACEOFF':
      return isOpeningRush(m) ? 'FACE-OFF\nOPENING RUSH: THE CLOCK WAITS' : 'FACE-OFF';
    case 'GOAL':
      return 'GOAL!';
    case 'PENALTY':
      return 'PENALTY — CARNAGE!';
    case 'PERIOD_END':
      return m.period >= m.cfg.periods ? 'FINAL HORN' : `END OF PERIOD ${m.period}`;
    case 'MATCH_END':
      return finalBanner(m);
    default:
      return '';
  }
}
