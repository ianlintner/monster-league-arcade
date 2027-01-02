/** What the stage reads from a football match. The match scene has all of it. */
import type { Kit, SpriteBook } from '@monster-league/shared-core/stage';
import type { LivePlay } from '../field/LivePlay';
import type { ControllerMap } from '../scenes/playerControl';
import type { ActorPresentationState } from '../scenes/spriteRenderer';
import type { TeamId } from '../sim/index';
import type { BannerKind } from '../ui/hud';
import type { EndZone } from './fieldMarks';
import type { HazardSpot } from './hazards';

export interface MatchView {
  readonly mode: 'PICK' | 'PRE_SNAP' | 'LIVE' | 'BANNER';
  readonly session: {
    readonly possession: TeamId;
    readonly los: number;
    /** Known after the end, and null after a tie. */
    readonly winner: TeamId | null;
    /** The two plays that were called, from the line-up on. */
    readonly selectedOffensePlayId?: string | null;
    readonly selectedDefensePlayId?: string | null;
  };
  /** The match is over and shows its result. */
  readonly gameOver: boolean;
  /**
   * The play. There is none in the huddle, and none in a `BANNER` either when the time ran out in
   * the huddle or the match is over.
   */
  readonly live: LivePlay | null;
  readonly liveLos: number;
  readonly liveElapsed: number;
  readonly firstDownFieldX: number;
  readonly isPassPlay: boolean;
  readonly isKickPlay: boolean;
  readonly windowsOpen: boolean;
  readonly passingUntil: number;
  readonly ballHolderId: string | null;
  readonly highlightDefender: number;
  readonly bannerKind: BannerKind;
  readonly presentation: ReadonlyMap<string, ActorPresentationState>;
  readonly ballFlight: {
    readonly fromX: number;
    readonly fromY: number;
    readonly toX: number;
    readonly toY: number;
    readonly t: number;
    readonly dur: number;
    readonly style: 'LOB' | 'BULLET';
  } | null;
  /** Somebody chooses between one point and two after a touchdown. */
  readonly patChoice?: object | null;
  /** Who plays which team; without it the second one is the computer's. */
  readonly controllers?: ControllerMap;
  readonly looseBall: { readonly x: number; readonly y: number } | null;
  readonly hazardManager: { readonly hazards: readonly HazardSpot[] } | null;
  readonly gasCloud: { readonly x: number; readonly y: number; readonly until: number } | null;
  readonly nastySnap: { readonly shroudRemaining: number } | null;
}

export interface StageTeam {
  readonly zone: EndZone;
  /** What the player in a position looks like, by the name of the position (`QB`, `DL1`). */
  dressed(position: string): { readonly book: SpriteBook; readonly kit: Kit };
}
