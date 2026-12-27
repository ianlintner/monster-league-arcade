/**
 * The read-only content of hockey's How to Play and results screens. Pure DOM
 * builders: no listeners and no state, so the overlay owns every button.
 */
import { el } from '@monster-league/shared-core/ui';
import type { MatchResult } from '../scene/scoreboard';

/** The match that was played. The setup form may already say something else. */
export interface HockeyResult extends MatchResult {
  homeName: string;
  awayName: string;
  players: 1 | 2;
}

const HOW_TO: ReadonlyArray<readonly [string, string]> = [
  ['WASD / ARROWS', 'Skate. On a phone, hold a finger on the ice and your skater follows it.'],
  ['SPACE · SHOOT', 'Fire at the net while your skater has the puck.'],
  ['E · PASS', 'Send the puck to the team-mate furthest up the ice.'],
  ['SHIFT · CHECK', 'Body check a rival. Keep holding it for turbo.'],
  ['Q · SWITCH', 'Take over another skater.'],
  ['P · PAUSE', 'Freeze the match, restart it or go back to the arcade.'],
  [
    'GAMEPAD',
    'Stick or D-pad skates. A shoots, B passes, C checks and turbos, the fourth button switches, Start pauses.',
  ],
  [
    '2 PLAYERS',
    'Player 1: WASD, J shoot, K pass, L check, Q switch. Player 2: arrows, Z shoot, X pass, C check, V switch. Or use a gamepad each.',
  ],
  [
    'THE RULES',
    'Three 60-second periods. Skip a break and the next period opens with a rush: goals count while the clock waits. Six penalties and your team forfeits at the final horn. A tie goes to a three-round shootout, then sudden death.',
  ],
];

export function howToList(): HTMLElement {
  const list = el('div', 'gsn-hockey-howto');
  list.dataset.testid = 'hockey-howto';
  for (const [key, text] of HOW_TO) {
    const line = el('p', 'gsn-hockey-howto__line');
    line.append(el('b', undefined, key), el('span', undefined, text));
    list.append(line);
  }
  return list;
}

/** One team's shootout attempts as a row of marks, readable without colour. */
function shootoutRow(team: 'home' | 'away', name: string, r: HockeyResult): HTMLElement {
  const row = el('div', 'gsn-hockey-shootout__row');
  row.append(el('span', 'gsn-hockey-shootout__name', name));
  for (const attempt of r.shootout?.rounds ?? []) {
    if (attempt.team !== team) continue;
    const mark = el('span', 'gsn-hockey-shootout__mark', attempt.scored ? 'GOAL' : 'SAVE');
    mark.dataset.team = team;
    mark.dataset.shot = attempt.scored ? 'goal' : 'miss';
    row.append(mark);
  }
  return row;
}

function verdict(r: HockeyResult): string {
  if (r.winner === null) return 'FINAL — TIE';
  return `${(r.winner === 'home' ? r.homeName : r.awayName).toUpperCase()} WIN!`;
}

function reason(r: HockeyResult): string {
  if (r.shootout) return `SHOOTOUT ${r.shootout.home} - ${r.shootout.away}`;
  return r.reason === 'CARNAGE' ? 'FORFEIT BY CARNAGE: TOO MANY PENALTIES' : 'FINAL SCORE';
}

export function resultCard(r: HockeyResult): HTMLElement {
  const card = el('div', 'gsn-hockey-result');
  card.dataset.testid = 'hockey-result';
  const score = el('div', 'gsn-hockey-result__line');
  score.append(
    el('span', 'gsn-hockey-result__team', r.homeName),
    el('span', 'gsn-hockey-result__score', `${r.home} - ${r.away}`),
    el('span', 'gsn-hockey-result__team', r.awayName),
  );
  card.append(
    el('span', 'gsn-hockey-result__verdict', verdict(r)),
    score,
    el('span', 'gsn-hockey-result__detail', reason(r)),
  );
  if (r.shootout?.rounds.length) {
    const table = el('div', 'gsn-hockey-shootout');
    table.append(shootoutRow('home', r.homeName, r), shootoutRow('away', r.awayName, r));
    card.append(table);
  }
  return card;
}
