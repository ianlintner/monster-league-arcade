/** Where the ball of the match is seen: in a hand, in the air, or loose on the grass. */
import { unprojectOldScreen } from '@monster-league/shared-core/stage';
import { THROWN, type Airborne } from './airborne';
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
/** The most yards a second it is seen to move like that, so nobody loses it on the way back. */
const QUICKEST = 60;

/** The hand that holds the ball, in yards from the feet of its owner. */
export interface Hand {
  readonly u: number;
  readonly lift: number;
  /** Whether a separate ball goes behind the holder, in front, or is already drawn in his sprite. */
  readonly ball?: 'behind' | 'front' | 'drawn';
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

  /**
   * `cut`: the picture jumps to another spot, so the ball does too. `middle` is where it lies before
   * the snap, in yards from the middle of the field. `air` knows what becomes of a throw.
   */
  update(
    dt: number,
    match: MatchView,
    line: number,
    holder: Holder | null,
    cut: boolean,
    middle = 0,
    air: Pick<Airborne, 'arc' | 'touched'> | null = null,
  ): void {
    const flight = air?.touched ? null : match.ballFlight;
    if (flight) {
      const share = flightShare(flight);
      const arc = air?.arc(ARC[flight.style]) ?? ARC[flight.style];
      const before = this.place;
      const now = {
        u: flight.fromY + (flight.toY - flight.fromY) * share,
        w: line + flight.fromX + (flight.toX - flight.fromX) * share,
        lift: THROWN + arc * 4 * share * (1 - share),
        how: 'flying' as const,
      };
      this.place = { ...now, turn: before.how === 'flying' ? wayOf(before, now) : undefined };
      return;
    }
    const goal = this.goal(match, line, holder, match.mode === 'PRE_SNAP' ? middle : 0);
    const { u, w, lift } = this.place;
    const [du, dw] = [goal.u - u, goal.w - w];
    const glide = cut ? 1 : 1 - Math.exp(-dt * GLIDE);
    const share = cut ? 1 : Math.min(glide, (QUICKEST * dt) / (Math.hypot(du, dw) || 1));
    this.place = {
      u: u + du * share,
      w: w + dw * share,
      lift: lift + (goal.lift - lift) * glide,
      how: goal.how,
      ...(goal.beyond ? { beyond: true } : {}),
      ...(goal.drawn ? { drawn: true } : {}),
    };
  }

  private goal(match: MatchView, line: number, holder: Holder | null, middle: number): BallPlace {
    const over = match.mode === 'BANNER';
    if (match.live && (over || match.mode === 'LIVE') && holder) return inHands(holder);
    if (match.looseBall) {
      const spot = unprojectOldScreen(match.looseBall.x, match.looseBall.y);
      return { u: spot.y - 26.5, w: spot.x, lift: 0, how: 'lying' };
    }
    if (over || match.mode === 'LIVE') return { ...this.place, lift: 0, how: 'lying' };
    return { u: middle, w: line - 0.2, lift: 0, how: 'lying' };
  }
}

/** A yard down the field is so many yards up the picture. */
const FLAT = 0.62;

/** Which way a ball points that has come from one place to another: along its way in the picture. */
function wayOf(from: BallPlace, to: BallPlace): number | undefined {
  const across = to.u - from.u;
  const up = (to.w - from.w) * FLAT + to.lift - from.lift;
  return Math.hypot(across, up) < 0.01 ? from.turn : Math.atan2(-up, across);
}

function inHands({ player, hand }: Holder): BallPlace {
  const { move } = player;
  const how = move === 'aim' || move === 'throw' ? 'upright' : 'lying';
  const behind = hand?.ball === 'behind';
  const drawn = hand?.ball === 'drawn';
  const w = player.w + (behind ? 0.01 : -0.02);
  if (hand) {
    return {
      u: player.u + hand.u,
      w,
      lift: Math.max(0.1, hand.lift),
      how,
      ...(behind ? { beyond: true } : {}),
      ...(drawn ? { drawn: true } : {}),
    };
  }
  const down = move === 'fall' || move === 'die';
  const side = player.facing > 4 ? -1 : 1;
  const lift = down ? 0.3 : how === 'upright' ? SHOULDER : HAND;
  return { u: player.u + side * 0.95, w, lift, how };
}
