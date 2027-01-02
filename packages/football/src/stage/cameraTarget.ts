/** Where the camera looks: the ball, and downfield of a passer who is still waiting. */
import type { FollowTarget } from '@monster-league/shared-core/stage';
import type { BallPlace } from './ball';
import type { ExtraPoint } from './extraPoint';
import type { MatchView } from './matchView';
import type { Player } from './players';

/** Yards of the field between the deepest player before the snap and the place the camera rests on. */
const BEHIND = 3.6;

/** What the picture shows right now. */
export interface Shown {
  readonly ball: BallPlace;
  /** Yards from the near back line to the line of scrimmage. */
  readonly line: number;
  /** Where the camera looked in the last frame. */
  readonly last: FollowTarget | null;
  readonly extra: ExtraPoint | null;
  /** Whoever runs with the ball. */
  readonly runner: Player | undefined;
  /** A throw is on its way, and nobody has touched it. */
  readonly thrown: boolean;
}

export function cameraTarget(match: MatchView, shown: Shown): FollowTarget {
  const { ball, line, last, extra, runner, thrown } = shown;
  if (match.gameOver && last) return { ...last, vu: 0, vw: 0 };
  if (extra) return extra.target(ball);
  if (match.mode === 'PICK' || !match.live) return { u: 0, w: line, vu: 0, vw: 0 };
  if (match.mode === 'PRE_SNAP') {
    // Everybody is in the picture, also a kicker who stands far behind the line.
    const back = Math.min(...match.live.actors.map((actor) => actor.x));
    return { u: 0, w: line + Math.min(-2.2, back + BEHIND), vu: 0, vw: 0 };
  }
  if (match.ballFlight && thrown) {
    const { fromX, fromY, toX, toY, dur } = match.ballFlight;
    const [vu, vw] = [(toY - fromY) / dur, (toX - fromX) / dur];
    return { u: ball.u, w: ball.w, vu, vw };
  }
  if (!runner || match.mode === 'BANNER') return { u: ball.u, w: ball.w, vu: 0, vw: 0 };
  const waiting = match.isPassPlay && !match.ballFlight && runner.w < line;
  if (waiting) return { u: runner.u * 0.7, w: runner.w + BEHIND, vu: 0, vw: 0 };
  return { u: runner.u, w: runner.w, vu: runner.vu, vw: runner.vw };
}
