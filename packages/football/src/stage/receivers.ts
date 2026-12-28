/** The letters over the receivers. */
import type { BadgeLetter } from '@monster-league/shared-core/stage';
import { buildFlight, resolvePass } from '../field/Ballistics';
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

/**
 * Whether he would catch a throw that leaves the hand now. It is settled in that moment: a defender
 * near the way of the ball gets it, wherever he stands on it. So the letter tells before.
 */
export function isOpen({ live }: Pick<MatchView, 'live'>, id: string): boolean {
  const receiver = live?.actors.find((actor) => actor.id === id);
  if (!live || !receiver) return false;
  const flight = buildFlight({ from: live.carrier, to: receiver, style: 'LOB' });
  const defenders = live.actors.filter(({ side }) => side === 'DEFENSE');
  return resolvePass(flight, defenders).kind === 'CLEAN_CATCH';
}
