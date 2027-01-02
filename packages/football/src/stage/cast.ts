/**
 * Everybody on the field, as shown: where the match has them during a play, and on their way between
 * two plays, for which the match has no players at all.
 */
import type { LivePlay } from '../field/LivePlay';
import type { PlayResult, TeamId } from '../sim/index';
import type { ActorPresentationState } from '../scenes/spriteRenderer';
import { Aftermath, endingOf, type Role } from './aftermath';
import type { Airborne } from './airborne';
import { Elbowroom } from './elbowroom';
import type { ExtraPoint } from './extraPoint';
import { Formation } from './formation';
import type { MatchView } from './matchView';
import { Player, huddleSpots, inFront, spotOf, type Spot } from './players';
import { Pursuit } from './pursuit';

/** From the huddle to the line everybody runs: the play is called, and somebody waits for the ball. */
const BREAK_HASTE = 1.7;
/** Seconds in which an arm throws. After that he looks after the ball like everybody else. */
const THROW = 0.55;
/** Yards behind his place in the huddle where nobody sees somebody who comes from further away. */
const STRAGGLE = 9;
/** Seconds after the whistle until a runner lies on the grass and needs no ring any more. */
const FOUND = 0.5;

/** Where the match is: who has the ball, and on which line. */
export interface Scene {
  readonly offense: TeamId;
  readonly los: number;
}

/** What the match does not know about the players of this moment. */
export interface Acts {
  /** A try for the extra point, acted out by the stage. */
  readonly extra: ExtraPoint | null;
  /** A throw that is or was in the air. */
  readonly air: Airborne | null;
  /** Yards that whoever kicks has stepped through the ball. */
  readonly step: number;
}

export class Cast {
  private readonly players = new Map<string, Player>();
  /** How the play on the field was lined up, and which play that was. */
  private formation = new Formation({
    live: null,
    session: { possession: 'home', los: 0, winner: null },
  });
  private lined: MatchView['live'] = null;
  private chase = new Pursuit(null);
  private readonly room = new Elbowroom();
  /** What everybody does after the whistle. */
  private after: Aftermath | null = null;
  /** The match stood still in the last frame. */
  private held = false;
  /** Seconds since the snap in which the match was not held by a tackle. */
  private sinceSnap = 0;
  /** Everybody stands where the play begins. */
  set = false;

  get all(): readonly Player[] {
    return [...this.players.values()];
  }

  get(id: string | null | undefined): Player | undefined {
    return id ? this.players.get(id) : undefined;
  }

  /** Whoever a play was about, for as long as he should be found in the crowd after the whistle. */
  get hero(): string | null {
    const { after } = this;
    return after && (after.glory || after.clock < FOUND) ? after.star : null;
  }

  /** Where the ball lies before the snap, in yards from the middle of the field. */
  get middle(): number {
    return this.formation.ball;
  }

  /** The picture cuts to another place: nobody walks there. */
  clear(): void {
    this.players.clear();
    this.after = null;
  }

  /** The ball is dead at this spot. `star` has it now. */
  ended(result: PlayResult, match: MatchView, star: string | null, ball: { u: number; w: number }) {
    const { live, presentation } = match;
    const outcome = live?.result().outcome;
    const held = outcome?.kind === 'WHISTLE' && outcome.reason === 'TACKLE';
    const tackled = held || (star !== null && presentation.get(star)?.downed === true);
    this.after = new Aftermath(endingOf(result), this.all, star, tackled, ball);
  }

  /** A kick was good. */
  kicked(ball: { u: number; w: number }): void {
    this.after = new Aftermath('goal', this.all, null, false, ball);
  }

  move(dt: number, match: MatchView, { offense, los }: Scene, acts: Acts): void {
    if (match.gameOver && this.players.size > 0) return this.stay(dt, match);
    if (acts.extra) return this.act(dt, acts.extra);
    // Between two plays the match has no players. They wait in the huddle, whatever comes next.
    const live = match.mode === 'PICK' ? null : match.live;
    if (live && live !== this.lined) {
      this.lined = live;
      this.formation = new Formation(match);
      this.chase = new Pursuit(live);
    }
    if (match.mode !== 'BANNER') this.after = null;
    this.after?.update(dt);
    if (!live || match.mode === 'PRE_SNAP') {
      this.sinceSnap = 0;
      this.room.clear();
      const places = live ? this.lineUp(live, los, acts).map(inFront) : huddleSpots(offense, los);
      this.walk(dt, places, live !== null);
      return;
    }
    this.set = false;
    // while a tackle holds the match nobody moves, nor slips into his lane
    const stopped = live.isHitStopActive();
    const held = stopped || this.held;
    this.held = stopped;
    if (!held) this.sinceSnap = match.liveElapsed;
    if (match.mode === 'LIVE' && !held && !match.ballFlight) this.chase.update(dt, live);
    const star = acts.air?.star ?? match.ballHolderId ?? live.carrier.id;
    const crowd = this.room.make(this.lineUp(live, los, acts), star, held ? 0 : dt);
    // the one with the ball is always where the rules have him
    const spots = crowd.map((spot) => (spot.id === star ? spot : inFront(spot)));
    this.only(spots);
    spots.forEach((spot, i) => {
      const state = live.actors[i]!;
      const player = this.of(spot);
      const told = match.presentation.get(spot.id);
      const role = told?.dead ? null : this.after?.roleOf(spot.id);
      if (role?.goes) {
        const there = inFront({ ...spot, ...role.goes, facing: role.facing ?? spot.facing });
        player.jog(there, dt, role.haste, { role });
        return;
      }
      const orders = {
        state,
        told: this.after ? dead(told) : told,
        role: role ?? jump(acts, spot),
      };
      const passing = spot.id === live.carrier.id ? throwing(match, acts.air) : null;
      player.track(spot, dt, { ...orders, passing, carries: spot.id === match.ballHolderId });
    });
  }

  /** To the huddle, or from there to the line. */
  private walk(dt: number, spots: readonly Spot[], breaking: boolean): void {
    this.only(spots);
    const there = spots.map((spot) => {
      const player = this.of(spot);
      // whom a long run has left far behind us comes into the picture right away
      if (!breaking) player.w = Math.max(player.w, spot.w - STRAGGLE);
      return player.jog(spot, dt, breaking ? BREAK_HASTE : 1);
    });
    this.set = breaking && there.every(Boolean);
  }

  /** Nobody is on the field but these. */
  private only(spots: readonly Spot[]): void {
    const known = new Set(spots.map((spot) => spot.id));
    for (const id of this.players.keys()) if (!known.has(id)) this.players.delete(id);
  }

  private of(spot: Spot): Player {
    let player = this.players.get(spot.id);
    if (!player) {
      player = new Player(spot);
      this.players.set(spot.id, player);
    }
    return player;
  }

  /** Where all players of a running play are, or stand before the snap. */
  private lineUp({ actors, carrier }: LivePlay, los: number, { air, step }: Acts): Spot[] {
    return actors.map((actor) => {
      const gap = Math.hypot(actor.x - carrier.x, actor.y - carrier.y);
      const lane = this.formation.shift(actor.id, this.sinceSnap, gap);
      if (!air) {
        const chase = this.chase.shift(actor.id);
        const through = actor === carrier ? step : 0;
        return spotOf(actor, los, { du: lane.du + chase.du, dw: lane.dw + chase.dw + through });
      }
      const { du, dw } = air.shift(actor.id);
      const left = 1 - air.share;
      return spotOf(actor, los, { du: du + lane.du * left, dw: dw + lane.dw * left });
    });
  }

  /** The match is over: they stay where they are, and one team is happy. */
  private stay(dt: number, match: MatchView): void {
    for (const player of this.players.values()) {
      const dead = match.presentation.get(player.id)?.dead === true;
      const told = dead ? { dead } : { celebrating: match.session.winner === player.team };
      player.stay(dt, { told });
    }
  }

  /** Everybody does what the try for the extra point asks of him. */
  private act(dt: number, extra: ExtraPoint): void {
    for (const spot of extra.spots) {
      const told = extra.toldOf(spot.id);
      this.of(spot).track(spot, dt, told ? { told } : {});
    }
  }
}

/** After the whistle only that counts of what the match says about him. */
const dead = (told: ActorPresentationState | undefined): ActorPresentationState | undefined =>
  told?.dead ? { dead: true } : undefined;

/** Somebody jumps for the ball. */
const jump = ({ air }: Acts, { id }: Spot): Role | null =>
  air?.jumps(id) ? { does: 'catch' } : null;

function throwing(match: MatchView, air: Airborne | null): 'aim' | 'throw' | null {
  if (!match.isPassPlay || match.mode !== 'LIVE') return null;
  if (match.ballFlight) return air && air.seconds < THROW ? 'throw' : null;
  return match.windowsOpen ? 'aim' : null;
}
