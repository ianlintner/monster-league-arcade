/**
 * The football match on the stage: reads the running match and shows it. It never changes the
 * match; the same match drives the old look.
 */
import {
  Stage,
  drawText,
  textWidth,
  toPicture,
  unprojectOldScreen,
  type FollowTarget,
  type Picture,
  type PictureInsets,
  type SpriteBook,
  type Kit,
  type Upright,
  type PropBox,
} from '@monster-league/shared-core/stage';
import type { LivePlay } from '../field/LivePlay';
import type { ActorPresentationState } from '../scenes/spriteRenderer';
import type { BannerKind } from '../ui/hud';
import type { TeamId } from '../sim/index';
import { ballAt, type BallPlace } from './ball';
import type { EndZone } from './fieldMarks';
import { FOOTBALL_LENS, Graveyard } from './graveyard';
import { Player, huddleSpots, lineW, spotOf, type Spot } from './players';
import { FieldWeather } from './weather';

/** What the stage reads from the match on every frame. The match scene has all of it. */
export interface MatchView {
  readonly mode: 'PICK' | 'PRE_SNAP' | 'LIVE' | 'BANNER';
  readonly session: { readonly possession: TeamId; readonly los: number };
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
  readonly looseBall: { readonly x: number; readonly y: number } | null;
}

export interface StageTeam {
  readonly book: SpriteBook;
  readonly kit: Kit;
  readonly zone: EndZone;
}

const RING = toPicture(0x24ffff);
const WORD_SHADOW = toPicture(0x240024);
const RECEIVERS = { 'WR/TE': 'A', 'RB2/WR': 'B', RB1: 'C' } as const;
/** Yards above the grass at the top of a throw. */
const ARC = { LOB: 7, BULLET: 2.4 } as const;
/** Height of the ball in a runner's arm and beside a passer's head, in yards. */
const HAND = 1.5;
const SHOULDER = 2.9;

export class FootballStage {
  readonly arena: Graveyard;
  readonly stage: Stage;
  private readonly teams: Readonly<Record<TeamId, StageTeam>>;
  private readonly players = new Map<string, Player>();
  private readonly weather: FieldWeather;
  /** Team with the ball as shown; the camera cuts when it changes. */
  private offense: TeamId | null = null;
  private mode: MatchView['mode'] | null = null;
  private ball: BallPlace = { u: 0, w: 35, lift: 0, flying: false };

  constructor(art: PropBox, teams: Readonly<Record<TeamId, StageTeam>>) {
    this.teams = teams;
    this.arena = new Graveyard(art, teams.home.zone, teams.away.zone);
    this.stage = new Stage(this.arena, FOOTBALL_LENS);
    this.weather = new FieldWeather(this.stage.particles);
  }

  fit(picture: Picture, insets?: PictureInsets): void {
    this.stage.fit(picture, insets);
  }

  /** Let `dt` seconds pass after the match has moved. */
  update(dt: number, match: MatchView): void {
    const { stage, arena } = this;
    const offense = match.live?.carrier.team ?? match.session.possession;
    const los = match.live ? match.liveLos : match.session.los;
    const cut = offense !== this.offense;
    if (cut) this.players.clear();
    this.offense = offense;
    const defense: TeamId = offense === 'home' ? 'away' : 'home';
    const line = lineW(los);
    arena.marks = {
      scrimmage: line,
      firstDown: match.live && match.firstDownFieldX < 110 ? match.firstDownFieldX : null,
      // Every team defends the far end zone: the painted zones change ends with the ball.
      near: this.teams[offense].zone,
      far: this.teams[defense].zone,
    };

    this.movePlayers(dt, match, los);
    this.ball = this.findBall(dt, match, line, cut);
    const target = this.lookAt(match, line);
    if (cut) stage.follow.jumpTo(target);
    if (this.mode === 'LIVE' && match.mode === 'BANNER') this.playEnded(match);
    this.mode = match.mode;
    this.weather.blow(dt, [...this.players.values()], stage.view, stage.camera);
    arena.crowd.calmDown(dt);
    stage.move(dt, target);
  }

  /** Everybody on the field, as shown. */
  get cast(): readonly Player[] {
    return [...this.players.values()];
  }

  /** Fill the air in view with embers up to `amount` particles. */
  flurry(amount: number): number {
    const { particles, camera } = this.stage;
    this.weather.flurry(amount - particles.count, camera);
    return particles.count;
  }

  /** Words that rise from a spot, like the damage of a hit. Returns those that go on. */
  popups<T extends { x: number; y: number; text: string; color: number; ttl: number }>(
    words: readonly T[],
    dt: number,
  ): T[] {
    const { picture, floor, camera } = this.stage;
    for (const word of words) {
      const at = unprojectOldScreen(word.x, word.y + 20);
      const foot = floor.stand(at.y - 26.5, at.x, camera);
      const x = foot.x - (textWidth(word.text) >> 1);
      const y = foot.y - 46 - Math.round(12 * (1 - word.ttl));
      drawText(picture, word.text, x, y, toPicture(word.color), WORD_SHADOW);
      word.ttl -= dt;
    }
    return words.filter((word) => word.ttl > 0);
  }

  draw(match: MatchView): void {
    this.stage.draw([...this.bodies(match), ballAt(this.ball, this.stage.time)]);
  }

  private movePlayers(dt: number, match: MatchView, los: number): void {
    const { live } = match;
    const spots: Spot[] =
      live && match.mode !== 'PICK'
        ? live.actors.map((actor) => spotOf(actor, los))
        : huddleSpots(this.offense!, los);
    const running = match.mode === 'LIVE' || match.mode === 'BANNER';
    const known = new Set(spots.map((spot) => spot.id));
    for (const id of this.players.keys()) if (!known.has(id)) this.players.delete(id);
    spots.forEach((spot, i) => {
      let player = this.players.get(spot.id);
      if (!player) {
        player = new Player(spot);
        this.players.set(spot.id, player);
      }
      if (!running) {
        player.jog(spot, dt);
        return;
      }
      const state = live!.actors[i]!;
      const told = match.presentation.get(spot.id);
      const passing = spot.id === live!.carrier.id ? this.throwing(match) : null;
      player.track(spot, dt, { state, passing, ...(told ? { told } : {}) });
    });
  }

  private throwing(match: MatchView): 'aim' | 'throw' | null {
    if (!match.isPassPlay || match.mode !== 'LIVE') return null;
    if (match.ballFlight) return match.liveElapsed <= match.passingUntil ? 'throw' : null;
    return match.windowsOpen ? 'aim' : null;
  }

  private findBall(dt: number, match: MatchView, line: number, cut: boolean): BallPlace {
    const flight = match.ballFlight;
    if (flight) {
      const share = Math.max(0, Math.min(1, flight.t / flight.dur));
      return {
        u: flight.fromY + (flight.toY - flight.fromY) * share,
        w: line + flight.fromX + (flight.toX - flight.fromX) * share,
        lift: HAND + 0.4 + ARC[flight.style] * 4 * share * (1 - share),
        flying: true,
      };
    }
    let goal: BallPlace = { u: 0, w: line - 0.2, lift: 0, flying: false };
    const live = match.mode === 'LIVE' || match.mode === 'BANNER';
    const holder = live && match.ballHolderId ? this.players.get(match.ballHolderId) : undefined;
    if (holder) goal = { ...goal, ...this.inHands(holder) };
    else if (match.looseBall) {
      const spot = unprojectOldScreen(match.looseBall.x, match.looseBall.y);
      goal = { ...goal, u: spot.y - 26.5, w: spot.x };
    } else if (live) goal = { ...goal, u: this.ball.u, w: this.ball.w };
    if (cut) return goal;
    // Handed over, picked up, dropped: the ball gets there in a tenth of a second.
    const keep = Math.exp(-dt * 22);
    const glide = (from: number, to: number): number => to + (from - to) * keep;
    return {
      u: glide(this.ball.u, goal.u),
      w: glide(this.ball.w, goal.w),
      lift: glide(this.ball.lift, goal.lift),
      flying: false,
    };
  }

  /** Where a held ball is: in the drawn hand when the sheet knows it, else about there. */
  private inHands(holder: Player): Omit<BallPlace, 'flying'> {
    const { hold } = this.teams[holder.team].book.drawing(holder.pose, 0);
    const w = holder.w - 0.02;
    if (hold) {
      const pixels = this.stage.actionScale;
      return { u: holder.u + hold.x / pixels, w, lift: Math.max(0.2, -hold.y / pixels) };
    }
    const down = holder.move === 'fall' || holder.move === 'die';
    const side = holder.facing > 4 ? -1 : 1;
    const lift = down ? 0.3 : holder.move === 'aim' ? SHOULDER : HAND;
    return { u: holder.u + side * 0.95, w, lift };
  }

  /** Where the camera looks: the ball, and downfield of a passer who is still waiting. */
  private lookAt(match: MatchView, line: number): FollowTarget {
    if (match.mode === 'PICK') return { u: 0, w: line - 3.6, vu: 0, vw: 0 };
    if (match.mode === 'PRE_SNAP') return { u: 0, w: line - 0.5, vu: 0, vw: 0 };
    if (match.ballFlight) {
      const { fromX, fromY, toX, toY, dur } = match.ballFlight;
      const [vu, vw] = [(toY - fromY) / dur, (toX - fromX) / dur];
      return { u: this.ball.u, w: this.ball.w, vu, vw };
    }
    const runner = match.live ? this.players.get(match.live.carrier.id) : undefined;
    if (!runner || match.mode === 'BANNER') {
      return { u: this.ball.u, w: this.ball.w, vu: 0, vw: 0 };
    }
    const waiting = match.isPassPlay && runner.w < line;
    if (waiting) return { u: runner.u * 0.7, w: runner.w + 5, vu: 0, vw: 0 };
    return { u: runner.u, w: runner.w, vu: runner.vu, vw: runner.vw };
  }

  private *bodies(match: MatchView): Generator<Upright> {
    const { live } = match;
    const inPlay = match.mode === 'LIVE' || match.mode === 'PRE_SNAP';
    const defenders = live?.actors.filter((actor) => actor.side === 'DEFENSE') ?? [];
    const steered = defenders[match.highlightDefender]?.id ?? live?.carrier.id;
    for (const player of this.players.values()) {
      const { book, kit } = this.teams[player.team];
      const pose = player.pose;
      const slot = player.id.slice(player.id.indexOf('-') + 1) as keyof typeof RECEIVERS;
      const badge =
        match.windowsOpen && !match.ballFlight && player.side === 'OFFENSE' && RECEIVERS[slot];
      yield {
        id: player.id,
        u: player.u,
        w: player.w,
        kit,
        shadow: 'body',
        drawing: (size) => book.drawing(pose, size),
        ...(inPlay && player.id === steered ? { ring: RING } : {}),
        ...(badge ? { badge } : {}),
      };
    }
  }

  private playEnded(match: MatchView): void {
    const { stage, arena } = this;
    const spot = { u: this.ball.u, w: this.ball.w };
    const hurt = [...match.presentation.values()].some((told) => told.dead);
    if (hurt) stage.impact.hit('casualty');
    else if ([...match.presentation.values()].some((told) => told.downed)) {
      stage.impact.hit('tackle');
    }
    this.weather.tackle(spot, hurt);
    const loud = { TOUCHDOWN: 1, TURNOVER: 0.8, FUMBLE: 0.8, CASUALTY: 0.75 } as const;
    arena.crowd.roar(loud[match.bannerKind as keyof typeof loud] ?? 0.25);
  }
}
