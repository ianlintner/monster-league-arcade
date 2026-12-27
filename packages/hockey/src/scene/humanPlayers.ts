/**
 * The human side of the rink: which team each local player drives, which skater
 * they control right now, and the sim orders their controls add up to. One slot
 * in a solo match, two (home and away) when two people share the machine.
 * Pure: no Phaser, no DOM.
 */
import type { InputFrame, MatchState, Skater, TeamId, Vec } from '../sim/types';
import { TEAMS } from '../sim/types';
import { DUO_LAYOUTS, emptyHumanInput, moveVector, SOLO_LAYOUT } from './inputModel';
import type { HumanInputState, KeyLayout } from './inputModel';

export interface HumanSlot {
  readonly team: TeamId;
  readonly input: HumanInputState;
  readonly layout: KeyLayout;
  /** Index into the team's on-ice skaters; the puck carrier overrides it. */
  selected: number;
}

/** One slot per human team; a single player always gets the full solo key set. */
export function humanSlots(humans: readonly TeamId[]): HumanSlot[] {
  const teams = TEAMS.filter((team) => humans.includes(team));
  const slot = (team: TeamId, layout: KeyLayout): HumanSlot => ({
    team,
    input: emptyHumanInput(),
    layout,
    selected: 0,
  });
  if (teams.length < 2) return [slot(teams[0] ?? 'home', SOLO_LAYOUT)];
  return teams.map((team, i) => slot(team, DUO_LAYOUTS[i]!));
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

export function cycleSkater(match: MatchState, slot: HumanSlot, step = 1): void {
  const count = onIce(match, slot.team).length;
  if (count) slot.selected = (((slot.selected + step) % count) + count) % count;
}

/** Turn every player's held controls and one-shot orders into one tick of sim input. */
export function humanFrame(
  match: MatchState,
  slots: readonly HumanSlot[],
  screenOf: (skater: Skater) => Vec,
): InputFrame {
  const frame: Required<InputFrame> = { move: {}, pass: [], shoot: [], check: [], turbo: [] };
  for (const slot of slots) {
    const st = slot.input;
    if (st.cycle !== 0) cycleSkater(match, slot, st.cycle);
    st.cycle = 0;
    const skater = controlledSkater(match, slot);
    frame.move[skater.id] = moveVector(st, screenOf(skater));
    for (const order of ['pass', 'shoot', 'check'] as const) {
      if (st[order]) frame[order].push(skater.id);
      st[order] = false;
    }
    if (st.turbo || st.padTurbo) frame.turbo.push(skater.id);
  }
  return frame;
}
