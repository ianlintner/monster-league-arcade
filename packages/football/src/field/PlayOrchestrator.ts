/**
 * PlayOrchestrator — turns live-field events into `GameSession.snap()` inputs.
 *
 * The LivePlay loop produces *physical* events (a tackle, a receiver running a
 * route, a QB who releases). This module owns the *down decision state* that
 * maps those events onto the sim's single source of truth:
 *   - pass: which target (A/B/C), throw style (lob/bullet), and the catch vs
 *     interception vs deflection resolution (via `resolvePass`).
 *   - tackle: damage dealt (`tackleDamage`) and whether the hit forces a fumble
 *     (via `resolveFumble` → `force.fumble`).
 *   - scramble: how a pass play that ended at the whistle (no ball in flight)
 *     is committed — sack, incomplete, or a QB run (via `resolveScrambleOutcome`).
 *
 * Pure TypeScript, deterministic under a seed, no Phaser. MatchScene drives the
 * fields with live inputs and reads the derived `snap` args once the down ends.
 */
import type { SnapOptions } from '../sim/GameSession';
import { baseTackleDamage, type DifficultyLike } from '../sim/tacklePolicy';
import { resolvePass, buildFlight, styleForHold } from './Ballistics';
import { resolveFumble } from './LooseBall';

export interface PassAttempt {
  /** Where the throw originated (QB yard-space). */
  fromX: number;
  fromY: number;
  /** Where the throw is aimed (receiver lead point). */
  toX: number;
  toY: number;
  /** Hold duration in ms → lob (< 180) or bullet (>= 180). */
  holdMs: number;
  /** Defender positions for interception/deflection resolution. */
  defenders: { id: string; x: number; y: number }[];
}

export interface TackleAttempt {
  /** Damage dealt to the carrier by the tackle. */
  damage: number;
  /** Chasers near the loose ball, for a possible fumble recovery. */
  chasers: { team: 'home' | 'away'; speed: number; distance: number }[];
  /** Whether the hit has enough force to force a fumble roll. */
  bigHit: boolean;
  /** Where the ball sits if a fumble occurs. */
  ballX: number;
  ballY: number;
}

/**
 * Resolve a pass attempt: build the closed-form flight from the QB to the
 * receiver lead point, then resolve catch vs interception vs deflection against
 * the defender positions. Returns the `snap()` args including the resolved
 * `target` for the sim.
 */
export function resolvePassAttempt(attempt: PassAttempt, target: 'A' | 'B' | 'C'): SnapOptions {
  const style = styleForHold(attempt.holdMs);
  const flight = buildFlight({
    from: { x: attempt.fromX, y: attempt.fromY },
    to: { x: attempt.toX, y: attempt.toY },
    style,
  });
  const resolution = resolvePass(
    flight,
    attempt.defenders.map((d) => ({ id: d.id, x: d.x, y: d.y, side: 'DEFENSE' as const })),
  );

  // Downfield yardage physically resolved on the field (x is downfield from the
  // LOS), so the sim uses the actual catch/interception spot rather than rolling
  // random air yardage from the playbook.
  const yards = Math.round(attempt.toX - attempt.fromX);

  switch (resolution.kind) {
    case 'INTERCEPTION':
      return {
        target,
        force: { complete: false, intercepted: true, sacked: false, yards },
      };
    case 'DEFLECTION':
      // A deflection breaks up the catch. Deterministic by design (no RNG):
      // a deflection always results in an incompletion in this scope.
      return {
        target,
        force: { complete: false, intercepted: false, sacked: false, yards },
      };
    default:
      // CLEAN_CATCH (or INCOMPLETE, which resolvePass never returns here).
      return {
        target,
        force: { complete: true, intercepted: false, sacked: false, yards },
      };
  }
}

/**
 * Resolve a tackle: damage dealt, plus a fumble roll when the hit qualifies as
 * a "big hit". The fumble (if any) is resolved deterministically via the
 * nearest, fastest chaser; `offense` is the offense's team id for turnover.
 */
export function resolveTackleAttempt(
  attempt: TackleAttempt,
  offense: 'home' | 'away',
  seed: number,
): SnapOptions {
  if (attempt.bigHit && attempt.chasers.length > 0) {
    const fumble = resolveFumble({
      x: attempt.ballX,
      y: attempt.ballY,
      offense,
      chasers: attempt.chasers,
      seed,
    });
    if (fumble.recoveredBy === null) {
      // Ball rolls dead: neither side takes it; treat as a normal tackle, no
      // forced fumble (possession is unchanged).
      return { force: { tackleDamage: attempt.damage } };
    }
    if (fumble.turnover) {
      // Defense recovered: a real turnover, so force the fumble (the sim treats
      // an explicit fumble as lost and flips possession).
      return { force: { fumble: true, tackleDamage: attempt.damage } };
    }
    // Offense recovered its own fumble: the ball stays with the offense. A fumble
    // did occur, but the down continues; do NOT force it as lost to the defense.
    return { force: { tackleDamage: attempt.damage } };
  }
  return { force: { tackleDamage: attempt.damage } };
}

/**
 * Shared live-down → `snap()` force mapping. Used by the scene (matchOutcome)
 * and the seeded headless batch, so the balance gate exercises the same
 * production down-resolution code players run. `tackleDamage` is applied only
 * for contact endings; a bounds/score finish has no tackle to scale.
 */
export interface DownForceInput {
  finalX: number;
  outOfBounds: boolean;
  tackler: string | null;
  /** Reason from the live whistle; `null` when the ball landed in flight. */
  reason: 'TACKLE' | 'OUT_OF_BOUNDS' | 'SCORE' | null;
  isPassPlay: boolean;
  difficulty: DifficultyLike;
}

export function buildDownForce(input: DownForceInput): NonNullable<SnapOptions['force']> {
  const force: NonNullable<SnapOptions['force']> = {
    yards: input.finalX,
    outOfBounds: input.outOfBounds,
  };
  // A tackle (named defender or the synthetic held-stick end) is contact.
  // Out-of-bounds / scores without a named tackler are not.
  const contact =
    input.reason === 'TACKLE' ||
    (Boolean(input.tackler) && input.reason !== 'OUT_OF_BOUNDS' && input.reason !== 'SCORE');
  if (contact && !input.outOfBounds) force.tackleDamage = baseTackleDamage(input.difficulty);

  if (input.isPassPlay && input.reason !== null) {
    const scramble = resolveScrambleOutcome({
      finalX: input.finalX,
      outOfBounds: input.outOfBounds,
      outcome: { kind: 'WHISTLE', reason: input.reason },
    });
    if (scramble.sacked) {
      force.sacked = true;
      // A sack is always contact, even if LivePlay recorded no named tackler
      // (a synthetic end behind the LOS). Give it the same measured hit so the
      // safety branch in GameSession sees the contact and charges the QB.
      if (!input.outOfBounds) force.tackleDamage = baseTackleDamage(input.difficulty);
    }
    if (scramble.qbRun) force.qbRun = true;
    force.yards = scramble.yards;
  }
  return force;
}

/**
 * Classify how a pass play that ended at the whistle (no ball in flight) should
 * be committed to the sim, based on the live carrier's final position and how
 * the down ended. Returns the `force` overrides to merge into `snap()`.
 *
 * The live carrier's `finalX` is downfield yards from the line of scrimmage
 * (negative = loss). A QB who never threw the ball is a *run*, not a pass:
 *   - tackled behind the LOS  → sack, preserving the measured loss;
 *   - out of bounds behind LOS → incomplete, preserving the measured loss so the
 *     next snap backs up the actual distance (e.g. -3 yards, not 0);
 *   - past the LOS (either way) → a run with the QB as carrier, keeping the gain.
 */
export function resolveScrambleOutcome(result: {
  finalX: number;
  outOfBounds: boolean;
  outcome: { kind: 'WHISTLE'; reason: 'TACKLE' | 'OUT_OF_BOUNDS' | 'SCORE' };
}): { sacked?: boolean; qbRun?: boolean; yards: number } {
  const yards = result.finalX;
  const behindLos = yards <= 0;
  if (result.outcome.reason === 'TACKLE' && behindLos) {
    return { sacked: true, yards };
  }
  if (result.outcome.reason === 'OUT_OF_BOUNDS' && behindLos) {
    return { sacked: true, yards };
  }
  if (yards > 0) {
    return { qbRun: true, yards };
  }
  // Zero-yard whistle (e.g. tackled exactly at the LOS): no gain, no sack flag.
  return { yards };
}
