/**
 * playerControl — the per-match controller map (ML-LEAGUE decision L4).
 *
 * One map replaces the old `HUMAN_TEAM` / `CPU_TEAM` constants. It is derived
 * once from `MatchSetup.players` and held by the scene; every runtime consumer
 * reads it through `MatchRuntime`. Input is sampled once per 60 Hz poll into a
 * snapshot per team, so two humans can steer carrier and defender at the same
 * time without consuming each other's press edges.
 */
import { emptySnapshot, type InputSnapshot } from '@monster-league/shared-core';
import type { TeamId } from '../sim/index';
import type { PlayerCount } from './matchSetup';

export type Controller = 'P1' | 'P2' | 'CPU';
export type ControllerMap = Record<TeamId, Controller>;

export const TEAMS: readonly TeamId[] = ['home', 'away'] as const;

/** 1P is byte-for-byte the old behaviour: P1 owns home, the CPU owns away. */
export const CONTROLLERS_1P: ControllerMap = { home: 'P1', away: 'CPU' };
/** 2P hot-seat: P1 owns home, P2 owns away, no CPU team. */
export const CONTROLLERS_2P: ControllerMap = { home: 'P1', away: 'P2' };

export function controllersFor(players: PlayerCount): ControllerMap {
  return players === 2 ? CONTROLLERS_2P : CONTROLLERS_1P;
}

export function opponentOf(team: TeamId): TeamId {
  return team === 'home' ? 'away' : 'home';
}

/** True when the given team's play is called by the AI coach. */
export function isCpuControlled(map: ControllerMap, team: TeamId): boolean {
  return map[team] === 'CPU';
}

/** `cpuOnOffense` is now just "the team with the ball is CPU-controlled". */
export function isCpuOnOffense(map: ControllerMap, possession: TeamId): boolean {
  return isCpuControlled(map, possession);
}

/** Session-facing form kept so existing callers/tests read naturally. */
export function cpuOnOffense(
  session: { possession: TeamId },
  map: ControllerMap = CONTROLLERS_1P,
): boolean {
  return isCpuOnOffense(map, session.possession);
}

/** Which InputManager slot a team's keys/touch/gamepad are polled from. */
export function inputSlot(map: ControllerMap, team: TeamId): 0 | 1 {
  return map[team] === 'P2' ? 1 : 0;
}

/**
 * Sample one team for this 60 Hz poll. `InputManager.poll` consumes edge
 * latches, so a CPU-controlled team must never poll: in 1P both teams share
 * slot 0, and a second poll would strip P1's edges and leak edge-less held
 * state into the CPU bucket. A neutral snapshot keeps CPU branches input-free.
 */
export function sampleTeamInput(
  map: ControllerMap,
  team: TeamId,
  poll: (slot: 0 | 1) => InputSnapshot,
): InputSnapshot {
  if (isCpuControlled(map, team)) return emptySnapshot();
  return poll(inputSlot(map, team));
}

/**
 * Only the possession team's fresh C press re-arms the pass-window latch.
 * A defender tapping C must not clear the offense QB's throw-to-C consume.
 */
export function shouldRearmPassLatch(
  team: TeamId,
  possession: TeamId,
  snapshot: InputSnapshot,
): boolean {
  return team === possession && snapshot.pressed.C;
}

/** The team whose player is currently choosing a play/nasty/audible. */
export function activeTeamFor(map: ControllerMap, possession: TeamId): TeamId {
  return isCpuControlled(map, 'away') ? 'home' : possession;
}

export const PLAYER_HINTS = {
  P1: { label: 'P1', move: 'WASD', buttons: 'J/K/L', start: 'P' },
  P2: { label: 'P2', move: 'arrows', buttons: 'Z/X/C', start: 'Enter' },
} as const;

/** Short label for huddles/prompts: `P2 — arrows + Z/X/C`. */
export function playerHint(map: ControllerMap, team: TeamId): string {
  const controller = map[team];
  if (controller === 'CPU') return 'CPU';
  const hint = PLAYER_HINTS[controller];
  return `${hint.label} — ${hint.move} + ${hint.buttons}`;
}

/** Sampled snapshots for both slots. Tests can supply a partial map. */
export function inputForTeam(
  map: ControllerMap,
  team: TeamId,
  inputs: Partial<Record<TeamId, InputSnapshot>>,
  fallback: InputSnapshot,
): InputSnapshot {
  return inputs[team] ?? inputs[map[team] === 'P2' ? 'away' : 'home'] ?? fallback;
}
