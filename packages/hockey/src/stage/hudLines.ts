/** The words of the stand-in score line and prompts, from the running hockey match. */
import { OLD_CAST, type HudLines, type Prompt } from '@monster-league/shared-core/stage';
import { formatClock } from '../scene/scoreboard';
import type { MatchState, TeamId } from '../sim/types';

const KEYS = { A: 'J', B: 'K', C: 'L' } as const;

/** `touch` shows the on-screen buttons A, B and C instead of keyboard keys. */
export function hudLines(
  match: MatchState,
  human: TeamId,
  paused: boolean,
  touch: boolean,
): HudLines {
  const name = (team: TeamId): string =>
    OLD_CAST[team === 'home' ? match.cfg.homeFaction : match.cfg.awayFaction].zone.name;
  const { goals } = match.stats;
  return {
    score: [
      `${name('home')} ${goals.home}`,
      `${name('away')} ${goals.away}`,
      `PERIOD ${match.period} ${formatClock(match.clock)}`,
    ].join('   '),
    headline: paused ? 'PAUSE' : headline(match, name),
    prompts: prompts(match, human, touch),
    meter: null,
  };
}

function headline(match: MatchState, name: (team: TeamId) => string): string {
  switch (match.phase) {
    case 'FACEOFF':
      return 'FACE-OFF';
    case 'GOAL':
      return 'GOAL!';
    case 'PENALTY':
      return 'PENALTY!';
    case 'PERIOD_END':
      return `END OF PERIOD ${match.period}`;
    case 'MATCH_END':
      return match.winner ? `${name(match.winner)} WIN!` : 'A TIE';
    default:
      return '';
  }
}

function prompts(match: MatchState, human: TeamId, touch: boolean): Prompt[] {
  const on = (button: 'A' | 'B' | 'C', text: string): Prompt => ({
    button: touch ? button : KEYS[button],
    text,
  });
  if (match.phase === 'MATCH_END') return [on('A', 'PLAY AGAIN')];
  if (match.phase !== 'PLAY') return [];
  const carrier = match.players.find((p) => p.id === match.puck.carrier);
  if (carrier?.team === human) return [on('A', 'SHOOT'), on('B', 'PASS'), on('C', 'TURBO')];
  return [on('B', 'SWITCH'), on('C', 'CHECK')];
}
