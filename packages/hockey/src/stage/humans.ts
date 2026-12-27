/**
 * The people at the controls: who they steer, and what their three buttons mean right now.
 * With the puck: A shoots, B passes, C is turbo. Without it: B switches to the free skater nearest
 * to the puck, C checks. SWITCH and TURBO, where a key has them, always mean just that. The stick
 * follows the screen.
 */
import type { InputSnapshot, PlayerIndex } from '@monster-league/shared-core';
import type { InputFrame, MatchState, Skater, TeamId } from '../sim/types';
import { toRink } from './rinkShape';

const GOALIE = 3;

export class Human {
  readonly team: TeamId;
  readonly player: PlayerIndex;
  /** Id of the skater this person steers. */
  selected: string | null = null;

  constructor(team: TeamId, player: PlayerIndex) {
    this.team = team;
    this.player = player;
  }

  /** The skater to steer: the one with the puck, else the last one chosen. */
  steer(match: MatchState): Skater | undefined {
    const free = this.free(match);
    const mine =
      free.find((p) => p.id === match.puck.carrier) ??
      free.find((p) => p.id === this.selected) ??
      this.nearest(match, free);
    this.selected = mine?.id ?? null;
    return mine;
  }

  /** Change to the skater nearest to the puck, or to the next nearest when already there. */
  switchSkater(match: MatchState): Skater | undefined {
    const others = this.free(match).filter((p) => p.id !== this.selected);
    const next = this.nearest(match, others);
    if (next) this.selected = next.id;
    return next;
  }

  /** The skaters this person could steer: on the ice, and no goalie. */
  free(match: MatchState): Skater[] {
    return match.players.filter(
      (p) => p.team === this.team && p.role !== GOALIE && p.penaltyBox <= 0,
    );
  }

  private nearest({ puck }: MatchState, among: Skater[]): Skater | undefined {
    const far = (p: Skater): number => Math.hypot(p.x - puck.x, p.y - puck.y);
    return [...among].sort((a, b) => far(a) - far(b))[0];
  }
}

/** One tick of orders for the engine. `up` is the team that attacks up the screen. */
export function humanFrame(
  match: MatchState,
  humans: readonly Human[],
  up: TeamId,
  poll: (player: PlayerIndex) => InputSnapshot,
): InputFrame {
  const frame: Required<InputFrame> = { move: {}, pass: [], shoot: [], check: [], turbo: [] };
  for (const human of humans) {
    const { x, y, pressed, buttons } = poll(human.player);
    let mine = human.steer(match);
    if (!mine) continue;
    if (mine.id === match.puck.carrier) {
      if (pressed.A) frame.shoot.push(mine.id);
      if (pressed.B) frame.pass.push(mine.id);
    } else {
      if (pressed.B || pressed.SWITCH) mine = human.switchSkater(match) ?? mine;
      if (pressed.C) frame.check.push(mine.id);
    }
    if (buttons.C || buttons.TURBO) frame.turbo.push(mine.id);
    frame.move[mine.id] = toRink(x, -y, up);
  }
  return frame;
}
