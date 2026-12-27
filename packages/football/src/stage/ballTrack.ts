/** Where the ball of the match is seen: in a hand, in the air, or loose on the grass. */
import { unprojectOldScreen } from '@monster-league/shared-core/stage';
import type { BallPlace } from './ball';
import type { MatchView } from './matchView';
import { lineW, type Player } from './players';

/** Yards above the grass at the top of a throw. */
const ARC = { LOB: 7, BULLET: 2.4 } as const;
/** Height of the ball in a runner's arm and beside a passer's head, in yards. */
const HAND = 1.5;
const SHOULDER = 2.9;
/** Handed over, picked up, dropped: the ball gets there in about a tenth of a second. */
const GLIDE = 22;

/** The hand that holds the ball, in yards from the feet of its owner. */
export interface Hand {
  readonly u: number;
  readonly lift: number;
}

export interface Holder {
  readonly player: Player;
  /** Known when the drawing of the player says where his hand is. */
  readonly hand: Hand | null;
}

const flightShare = ({ t, dur }: { t: number; dur: number }): number =>
  Math.max(0, Math.min(1, t / dur));

/** The spot where a throw comes down, and how much of its way is left, 1 to 0. */
export function catchSpot(match: MatchView): { u: number; w: number; left: number } | null {
  const flight = match.ballFlight;
  if (!flight) return null;
  return { u: flight.toY, w: lineW(match.liveLos) + flight.toX, left: 1 - flightShare(flight) };
}

export class BallTrack {
  place: BallPlace = { u: 0, w: 35, lift: 0, how: 'lying' };

  /** `cut`: the picture jumps to another spot, so the ball does too. */
  update(dt: number, match: MatchView, line: number, holder: Holder | null, cut: boolean): void {
    const flight = match.ballFlight;
    if (flight) {
      const share = flightShare(flight);
      this.place = {
        u: flight.fromY + (flight.toY - flight.fromY) * share,
        w: line + flight.fromX + (flight.toX - flight.fromX) * share,
        lift: HAND + 0.4 + ARC[flight.style] * 4 * share * (1 - share),
        how: 'flying',
      };
      return;
    }
    const goal = this.goal(match, line, holder);
    const keep = cut ? 0 : Math.exp(-dt * GLIDE);
    const glide = (from: number, to: number): number => to + (from - to) * keep;
    this.place = {
      u: glide(this.place.u, goal.u),
      w: glide(this.place.w, goal.w),
      lift: glide(this.place.lift, goal.lift),
      how: goal.how,
    };
  }

  private goal(match: MatchView, line: number, holder: Holder | null): BallPlace {
    const live = match.mode === 'LIVE' || match.mode === 'BANNER';
    if (live && holder) return inHands(holder);
    if (match.looseBall) {
      const spot = unprojectOldScreen(match.looseBall.x, match.looseBall.y);
      return { u: spot.y - 26.5, w: spot.x, lift: 0, how: 'lying' };
    }
    if (live) return { ...this.place, lift: 0, how: 'lying' };
    return { u: 0, w: line - 0.2, lift: 0, how: 'lying' };
  }
}

function inHands({ player, hand }: Holder): BallPlace {
  const { move } = player;
  const how = move === 'aim' || move === 'throw' ? 'upright' : 'lying';
  const w = player.w - 0.02;
  if (hand) return { u: player.u + hand.u, w, lift: Math.max(0.1, hand.lift), how };
  const down = move === 'fall' || move === 'die';
  const side = player.facing > 4 ? -1 : 1;
  const lift = down ? 0.3 : how === 'upright' ? SHOULDER : HAND;
  return { u: player.u + side * 0.95, w, lift, how };
}
