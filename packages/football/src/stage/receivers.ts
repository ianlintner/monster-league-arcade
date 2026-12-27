/** The letters over the receivers. */
import type { BadgeLetter } from '@monster-league/shared-core/stage';
import type { MatchView } from './matchView';

const LETTERS: Readonly<Record<string, BadgeLetter>> = { 'WR/TE': 'A', 'RB2/WR': 'B', RB1: 'C' };

/**
 * Who gets which letter, by player: all three receivers while you may throw, and once the ball is
 * in the air only the one who waits for it. A throw ends at the feet of its receiver.
 */
export function receiverBadges(match: MatchView): ReadonlyMap<string, BadgeLetter> {
  const { live, ballFlight: flight } = match;
  if (!live || (!match.windowsOpen && !flight)) return new Map();
  const receivers = live.actors.filter(({ side, slot }) => side === 'OFFENSE' && slot in LETTERS);
  if (flight) {
    const way = (actor: { x: number; y: number }): number =>
      Math.hypot(actor.x - flight.toX, actor.y - flight.toY);
    receivers.sort((a, b) => way(a) - way(b));
    receivers.length = Math.min(receivers.length, 1);
  }
  return new Map(receivers.map(({ id, slot }) => [id, LETTERS[slot]!]));
}
