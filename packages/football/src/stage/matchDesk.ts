/** What the interface needs from the match it talks about, and what it tells the match. */
import type { FactionId } from '@monster-league/shared-core';
import type { GameScreen } from '@monster-league/shared-core/stage';
import type { PauseItem } from '@monster-league/shared-core/ui16';
import type { MatchRuntime } from '../scenes/matchController';
import type { PlayResult, TeamId } from '../sim/index';
import type { Label } from './fieldWords';

/** The running match, with the calls a player can make. */
export interface MatchDesk extends MatchRuntime {
  /** Call any play of the book for the team with the ball. */
  callPlay(id: string): void;
  /** Call how to line up against the other team, which has waited for it. */
  callDefense(id: string): void;
  extraPoint(kind: 'KICK' | 'CONVERSION'): void;
}

export interface MatchInterfaceOptions {
  readonly desk: MatchDesk;
  readonly game: GameScreen;
  readonly teams: Readonly<Record<TeamId, FactionId>>;
  /** What is written under the word of the kick-off. */
  readonly place: string;
  readonly pauseItems: readonly PauseItem[];
  /** Words over the field, for this picture. */
  readonly labels: () => readonly Label[];
  /**
   * The ball is dead. `told` means that a banner says what the play was worth. Returns for how many
   * seconds the ball is still in the air, after a kick.
   */
  readonly onWhistle: (result: PlayResult, word: string, told: boolean) => number;
  /** Points after a touchdown were tried. */
  readonly onExtraPoint: (kind: 'KICK' | 'CONVERSION', good: boolean) => number;
  /** Leave the match for the teams. Without it the last screen offers only what follows. */
  readonly onNewTeams?: () => void;
  /** What comes after the final score, when it is not the same match again. */
  readonly onEnd?: { readonly label: string; readonly run: () => void };
}
