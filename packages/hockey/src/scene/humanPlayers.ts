/**
 * The human side of the rink: which team each local player drives, which skater
 * they control right now, and the sim orders their controls add up to. One slot
 * in a solo match, two (home and away) when two people share the machine.
 * Pure: no Phaser, no DOM.
 */
import type { InputSnapshot, PlayerIndex } from '@monster-league/shared-core';
import type { InputFrame, MatchState, Skater, TeamId } from '../sim/types';
import { TEAMS } from '../sim/types';

export interface HumanSlot {
  readonly team: TeamId;
  /** Whose keys, gamepad and touches these are on the shared InputManager. */
  readonly player: PlayerIndex;
  /** Index into the team's on-ice skaters; the puck carrier overrides it. */
  selected: number;
}

/** One slot per human team; a single player always has the first player's controls. */
export function humanSlots(humans: readonly TeamId[]): HumanSlot[] {
  const teams = TEAMS.filter((team) => humans.includes(team));
  return (teams.length ? teams : (['home'] as const)).map((team, i) => ({
    team,
    player: i === 0 ? 0 : 1,
    selected: 0,
  }));
}

function onIce(match: MatchState, team: TeamId): Skater[] {
  return match.players.filter((p) => p.team === team && p.role < 3 && p.penaltyBox <= 0);
}

/** The skater a player drives: their team's puck carrier, else the one they picked. */
export function controlledSkater(match: MatchState, slot: HumanSlot): Skater {
  const mates = onIce(match, slot.team);
  return (
    mates.find((p) => p.id === match.puck.carrier) ??
    mates[slot.selected % Math.max(1, mates.length)] ??
    match.players.find((p) => p.team === slot.team)!
  );
}

export function cycleSkater(match: MatchState, slot: HumanSlot): void {
  slot.selected = (slot.selected + 1) % Math.max(1, onIce(match, slot.team).length);
}

/**
 * One tick of sim orders from one poll of every player's controls. The manager hands out each
 * press in exactly one poll, so one press is one order; held buttons are orders every tick.
 */
export function humanFrame(
  match: MatchState,
  slots: readonly HumanSlot[],
  controls: readonly InputSnapshot[],
): InputFrame {
  const frame: Required<InputFrame> = { move: {}, pass: [], shoot: [], check: [], turbo: [] };
  for (const [i, slot] of slots.entries()) {
    const { x, y, pressed, buttons } = controls[i]!;
    if (pressed.SWITCH) cycleSkater(match, slot);
    const { id } = controlledSkater(match, slot);
    frame.move[id] = { x, y };
    if (pressed.A) frame.shoot.push(id);
    if (pressed.B) frame.pass.push(id);
    if (pressed.C) frame.check.push(id);
    if (buttons.C || buttons.TURBO) frame.turbo.push(id);
  }
  return frame;
}
