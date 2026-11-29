import type { LivePlay } from '../field/LivePlay';
import type { TeamId } from '../sim/index';
import type { MatchRuntime } from './matchController';

/**
 * Human pass input: C opens receiving windows (scope: behind LOS); A/B/C throw
 * to the matching receiver while they are open. Hold length sets style.
 *
 * Extracted from `matchSim.updateLive` to keep that module under the file-size
 * ceiling; it remains pure presentation routing over the `MatchRuntime` surface.
 * `team` selects whose keys drive the QB (P1 home in 1P, whoever has the ball
 * in 2P).
 */
export function updateHumanPassInput(
  s: MatchRuntime,
  dt: number,
  live: LivePlay,
  commit: (t: 'A' | 'B' | 'C') => void,
  team: TeamId = 'home',
): void {
  const cHeld = s.buttonHeld('C', team);

  // The C press that opens the windows must NOT also throw to receiver C in the
  // same press: it is consumed once. Only a *fresh* subsequent C press (its own
  // keydown) — while windows are already open — is treated as a throw to C.
  if (s.pressedBtn('C', team) && !s.windowsOpen && !s.windowOpenPressConsumed) {
    // Windows may only open while the QB is behind (or on) the line of scrimmage.
    const qb = live.snapshot().actors.find((a) => a.id === live.carrier.id);
    if (qb && qb.x <= 0) {
      s.windowsOpen = true;
      s.passHoldMs = 0;
      s.windowOpenPressConsumed = true;
    }
  }

  if (s.windowsOpen) {
    // A/B throw on *release*, so a held receiver button accumulates hold time.
    if (s.buttonHeld('A', team)) {
      if (!s.heldThrowKey) s.heldThrowKey = 'A';
    } else if (s.buttonHeld('B', team)) {
      if (!s.heldThrowKey) s.heldThrowKey = 'B';
    }
    const aUp = s.releasedBtn('A', team);
    const bUp = s.releasedBtn('B', team);
    const released =
      s.heldThrowKey === 'A' && aUp ? 'A' : s.heldThrowKey === 'B' && bUp ? 'B' : null;
    const cUp = s.releasedBtn('C', team);
    const cTarget = !s.windowOpenPressConsumed && cUp ? 'C' : null;

    // Accumulate hold time by *elapsed* time (seconds → ms), not per rendered frame.
    if (s.heldThrowKey || (cHeld && !s.windowOpenPressConsumed)) {
      s.passHoldMs += dt * 1000;
    } else if (!released && !cTarget) {
      s.passHoldMs = 0;
    }

    const target = released ?? cTarget;
    if (target) {
      commit(target);
      s.heldThrowKey = null;
    }
  } else {
    s.passHoldMs = 0;
    s.heldThrowKey = null;
  }
}
