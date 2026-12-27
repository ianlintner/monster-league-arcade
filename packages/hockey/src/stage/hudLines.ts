/** The words of the stand-in score line, headline and prompts, from the running hockey match. */
import { OLD_CAST, type HudLines, type Prompt } from '@monster-league/shared-core/stage';
import { formatClock } from '../scene/scoreboard';
import { canSkipBreak, isOpeningRush } from '../sim/pace';
import { otherTeam, type MatchState, type TeamId } from '../sim/types';
import type { Human } from './humans';

/** All that the words depend on. */
export interface HockeyMoment {
  readonly match: MatchState;
  readonly humans: readonly Human[];
  readonly paused: boolean;
  /** The result has been up long enough to be answered. */
  readonly settled: boolean;
  /** Whether there is a setup screen to go back to. */
  readonly canChangeTeams: boolean;
  /** The first player has on-screen buttons A, B and C instead of keys. */
  readonly touch: boolean;
}

type Button = 'A' | 'B' | 'C' | 'START';
type Line = readonly [button: Button, does: string];

/** The keys of the first and of the second player. */
const KEYS: readonly Readonly<Record<Button, string>>[] = [
  { A: 'J', B: 'K', C: 'L', START: 'P' },
  { A: 'Z', B: 'X', C: 'C', START: 'P' },
];

export function hudLines(moment: HockeyMoment): HudLines {
  const { match } = moment;
  const name = (team: TeamId): string =>
    OLD_CAST[team === 'home' ? match.cfg.homeFaction : match.cfg.awayFaction].zone.name;
  const { goals } = match.stats;
  return {
    score: [`${name('home')} ${goals.home}`, `${name('away')} ${goals.away}`, time(match)],
    ...(moment.paused ? { headline: 'PAUSE' } : headline(match, name)),
    prompts: prompts(moment),
    meter: null,
  };
}

/** After a skipped break the puck is live before the clock is. */
function time(match: MatchState): string {
  if (match.phase === 'MATCH_END') return 'FINAL';
  if (match.phase === 'PLAY' && isOpeningRush(match)) return `P${match.period} OPENING RUSH`;
  return `PERIOD ${match.period} ${formatClock(match.clock)}`;
}

function headline(
  match: MatchState,
  name: (team: TeamId) => string,
): Pick<HudLines, 'headline' | 'detail'> {
  const { period, winner } = match;
  switch (match.phase) {
    case 'FACEOFF':
      return {
        headline: 'FACE-OFF',
        ...(isOpeningRush(match) ? { detail: 'OPENING RUSH - THE CLOCK WAITS' } : {}),
      };
    case 'GOAL':
      return { headline: 'GOAL!' };
    case 'PENALTY':
      return { headline: 'PENALTY!' };
    case 'PERIOD_END':
      return { headline: period >= match.cfg.periods ? 'FINAL HORN' : `END OF PERIOD ${period}` };
    case 'MATCH_END':
      return {
        headline: winner ? `${name(winner)} WIN!` : 'A TIE',
        detail: verdict(match, name),
      };
    default:
      return { headline: '' };
  }
}

/** The final score, and why it ended like that when the score alone does not say it. */
function verdict(match: MatchState, name: (team: TeamId) => string): string {
  const { winner, endReason, shootout, stats } = match;
  if (!winner) return `${stats.goals.home} - ${stats.goals.away}`;
  const loser = otherTeam(winner);
  if (endReason === 'CARNAGE') return `${name(loser)} HAD TOO MANY PENALTIES`;
  const score = `${stats.goals[winner]} - ${stats.goals[loser]}`;
  if (endReason !== 'SHOOTOUT' || !shootout) return score;
  return `${score}   SHOOTOUT ${shootout[winner]} - ${shootout[loser]}`;
}

/** Every prompt names a button that really does something at this moment. */
function prompts(moment: HockeyMoment): Prompt[] {
  const { match, humans, canChangeTeams } = moment;
  const on = (lines: readonly Line[], player = 0): Prompt[] =>
    lines.map(([button, text]) => ({
      // The touch controls are the first player's.
      button: moment.touch && player === 0 ? button : KEYS[player]![button],
      text,
    }));
  const changeTeams: readonly Line[] = canChangeTeams ? [['B', 'CHANGE TEAMS']] : [];
  if (moment.paused) return on([['START', 'GO ON'], ...changeTeams]);
  switch (match.phase) {
    // It works at any time, but here is the time to read it.
    case 'FACEOFF':
      return on([['START', 'PAUSE']]);
    case 'PLAY':
      return humans.flatMap((human) => on(inPlay(match, human), human.player));
    case 'PERIOD_END':
      return canSkipBreak(match) ? on([['A', 'GO ON']]) : [];
    case 'MATCH_END':
      return moment.settled ? on([['A', 'PLAY AGAIN'], ...changeTeams]) : [];
    default:
      return [];
  }
}

function inPlay(match: MatchState, human: Human): readonly Line[] {
  const free = human.free(match);
  if (free.length === 0) return [];
  const alone = free.length === 1;
  if (free.some(({ id }) => id === match.puck.carrier)) {
    return [['A', 'SHOOT'], ...(alone ? [] : [['B', 'PASS'] as const]), ['C', 'TURBO']];
  }
  return [...(alone ? [] : [['B', 'SWITCH'] as const]), ['C', 'CHECK']];
}
