/**
 * The football match on the stage: reads the running match and shows it. It never changes the
 * match; the same match drives the old look.
 */
import {
  RINGS,
  RING_EDGE,
  SIZE_STEPS,
  Stage,
  type FollowTarget,
  type Layer,
  type Picture,
  type PictureInsets,
  type Upright,
  type PropBox,
} from '@monster-league/shared-core/stage';
import type { LivePlay } from '../field/LivePlay';
import type { PlayResult, TeamId } from '../sim/index';
import { ballAt, gripOf, type BallPlace } from './ball';
import { BallTrack, catchSpot, type Holder } from './ballTrack';
import { ExtraPoint, TRY_LINE, type Try } from './extraPoint';
import { FieldWords, type Label } from './fieldWords';
import { Formation } from './formation';
import { postsAt } from './goalPost';
import { FOOTBALL_LENS, Graveyard } from './graveyard';
import { hazardPlace } from './hazards';
import type { Posts } from './kick';
import type { MatchView, StageTeam } from './matchView';
import { receiverBadges } from './receivers';
import { Player, huddleSpots, lineW, spotOf, type Spot } from './players';
import { SpecialTeams } from './specialTeams';
import { FieldWeather } from './weather';

/** Yards from the middle to the edge of the ring where a throw lands, and how much it closes in. */
const CATCH_RING = { least: 0.8, more: 1.9 };
/** Characters are drawn in four sizes; the smallest is easy to read however far away it is. */
const SMALLEST = SIZE_STEPS.length - 1;
/** Yards of the field between the deepest player before the snap and the place the camera rests on. */
const BEHIND = 3.6;
/** Nobody jogs further than this to the next huddle: the picture cuts to it. */
const FAR = 30;
/** Yards from the near back line to a punt that nobody can bring back. */
const DEEP = 116;
/** From the huddle to the line everybody runs: the play is called, and somebody waits for the ball. */
const BREAK_HASTE = 1.7;

/** Where the match is: who has the ball, and on which line. */
interface Scene {
  readonly offense: TeamId;
  readonly los: number;
}

export class FootballStage {
  readonly arena: Graveyard;
  readonly stage: Stage;
  private readonly teams: Readonly<Record<TeamId, StageTeam>>;
  private readonly players = new Map<string, Player>();
  private readonly weather: FieldWeather;
  /** As shown; the camera cuts when another team has the ball. */
  private scene: Scene | null = null;
  private target: FollowTarget | null = null;
  private mode: MatchView['mode'] | null = null;
  /** How the play on the field was lined up, and which play that was. */
  private formation = new Formation({
    live: null,
    session: { possession: 'home', los: 0, winner: null },
  });
  private lined: MatchView['live'] = null;
  /** Seconds since the snap in which the match was not held by a tackle. */
  private sinceSnap = 0;
  private readonly track = new BallTrack();
  /** Casualties whose bones have flown already. */
  private readonly scattered = new WeakSet<object>();
  private readonly words = new FieldWords();
  /** What is written over the field in this picture. */
  labels: readonly Label[] = [];
  private readonly special = new SpecialTeams();
  /** Everybody stands where the play begins. */
  set = false;

  constructor(art: PropBox, teams: Readonly<Record<TeamId, StageTeam>>) {
    this.teams = teams;
    this.arena = new Graveyard(art, teams.home.zone, teams.away.zone);
    this.stage = new Stage(this.arena, FOOTBALL_LENS);
    this.weather = new FieldWeather(this.stage.particles);
  }

  resize(picture: Picture, insets?: PictureInsets): void {
    this.stage.resize(picture, insets);
  }

  /** Let `dt` seconds pass after the match has moved. */
  update(dt: number, match: MatchView): void {
    const { stage, arena } = this;
    this.words.update(dt);
    const tries = this.special.follow(
      dt,
      match,
      () => new ExtraPoint(this.sceneOf(match).offense, this.posts),
      (cheer, moment) => {
        arena.crowd.roar(cheer);
        if (moment === 'stopped') stage.hit('tackle', { ...this.ball, lift: 2 });
        if (moment === 'goal') this.weather.sparks(this.ball);
      },
    );
    const scene = this.sceneOf(match);
    const { offense, los } = scene;
    const line = lineW(los);
    const far = match.mode === 'PICK' && Math.abs(this.ball.w - line) > FAR;
    const cut = far || tries || offense !== this.scene?.offense;
    if (cut) this.players.clear();
    this.scene = scene;
    const defense: TeamId = offense === 'home' ? 'away' : 'home';
    arena.marks = {
      scrimmage: line,
      firstDown: match.live && match.firstDownFieldX < 110 ? match.firstDownFieldX : null,
      // Every team defends the far end zone: the painted zones change ends with the ball.
      near: this.teams[offense].zone,
      far: this.teams[defense].zone,
    };

    this.movePlayers(dt, match, scene);
    const before = this.ball;
    const loose = this.special.ball;
    if (loose) this.track.place = loose;
    else this.track.update(dt, match, line, this.holder(match), cut, this.formation.ball);
    const flew = before.how === 'flying' && this.ball.how === 'flying';
    if (flew && (match.ballFlight || loose)) this.weather.trail(before, this.ball);
    const target = this.lookAt(match, line);
    this.target = target;
    if (cut) stage.follow.jumpTo(target, this.ball);
    this.watchHazards(dt, match);
    if (this.mode === 'LIVE' && match.mode === 'BANNER') this.playEnded(match);
    this.mode = match.mode;
    this.weather.blow(dt, [...this.players.values()], stage.view, stage.camera);
    arena.crowd.calmDown(dt);
    stage.move(dt, target, this.ball);
  }

  /** The place of the match. After the final whistle the last scene stays. */
  private sceneOf({ live, liveLos, session, gameOver }: MatchView): Scene {
    if (gameOver && this.scene) return this.scene;
    const { extra } = this.special;
    if (extra) return { offense: extra.offense, los: TRY_LINE - lineW(0) };
    if (live) return { offense: live.carrier.team, los: liveLos };
    return { offense: session.possession, los: session.los };
  }

  /** The ball as shown. */
  get ball(): BallPlace {
    return this.track.place;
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

  /** Damage of hits. Returns what goes on. */
  popups<T extends Parameters<FieldWords['popups']>[0][number]>(
    hits: readonly T[],
    dt: number,
  ): T[] {
    return this.words.popups(hits, dt);
  }

  /** Players who came apart: their bones fly, their name stays a while. Returns those that go on. */
  casualties<T extends Parameters<FieldWords['casualties']>[0][number]>(
    fallen: readonly T[],
    dt: number,
  ): T[] {
    return this.words.casualties(fallen, dt, (victim, at) => {
      if (!this.scattered.has(victim)) this.weather.scatter(at);
      this.scattered.add(victim);
    });
  }

  /** The ball is dead. Returns for how many seconds a kick is still in the air. */
  whistle(result: PlayResult, word: string, { session }: MatchView): number {
    this.words.ended(word, this.ball);
    // the other team counts from its own goal line, which is the far one
    const landing = result.touchback ? DEEP : lineW(100 - session.los);
    const wait = this.special.whistle(result, this.ball, landing, this.posts);
    if (wait > 0) this.weather.tackle(this.ball);
    return wait;
  }

  /** The try after a touchdown begins. Returns the seconds until everybody knows how it ends. */
  tryExtra(kind: Try, good: boolean): number {
    return this.special.attempt(kind, good, this.scene!.offense, this.posts);
  }

  private get posts(): Posts {
    return postsAt(this.stage.actionScale);
  }

  /** Draw the picture. `words` writes the interface, which must not hide the ball. */
  draw(match: MatchView, words?: Layer): void {
    const { arena, stage } = this;
    const traps = arena.hazards.bodies(stage.time);
    const bodies = [...traps, ...this.bodies(match), ballAt(this.ball, stage.time)];
    const landing: Layer = (picture, camera) => {
      const spot = catchSpot(match);
      if (!spot) return;
      const { x, y, scale } = stage.floor.stand(spot.u, spot.w, camera);
      const reach = Math.round((CATCH_RING.least + CATCH_RING.more * spot.left) * scale);
      picture.ring(x, y, reach, RINGS.carrier, RING_EDGE);
    };
    stage.draw(bodies, landing, (picture, camera) => {
      this.labels = this.words.take(stage);
      words?.(picture, camera);
    });
  }

  private watchHazards(dt: number, match: MatchView): void {
    const { stage, arena } = this;
    const { hazards } = arena;
    arena.time = stage.time;
    const cloud = match.gasCloud;
    const gas =
      cloud && match.mode === 'LIVE' && match.liveElapsed <= cloud.until
        ? { u: cloud.y - 26.5, w: cloud.x }
        : null;
    for (const mine of hazards.watch(match.hazardManager?.hazards ?? [], gas)) {
      // A dive clears a mine without harm; anybody else sets it off.
      const runner = match.live && this.players.get(match.live.carrier.id);
      if (match.mode !== 'LIVE' || runner?.move === 'dive') continue;
      const at = hazardPlace(mine);
      stage.hit('crunch', { ...at, lift: 1.4 });
      hazards.explode(at, stage.particles);
      arena.crowd.roar(0.7);
    }
    const far = stage.camera.w + Math.min(stage.view.ahead[0]!, 60) + 2;
    hazards.blow(dt, stage.particles, stage.camera, far);
  }

  /** Where all players of a running play are, or stand before the snap. */
  private lineUp({ actors, carrier }: LivePlay, los: number): Spot[] {
    return actors.map((actor) => {
      const gap = Math.hypot(actor.x - carrier.x, actor.y - carrier.y);
      const { du, dw } = this.formation.shift(actor.id, this.sinceSnap, gap);
      // whoever kicks takes a step through the ball
      const step = actor === carrier ? this.special.step : 0;
      return spotOf(actor, los, { du, dw: dw + step });
    });
  }

  private movePlayers(dt: number, match: MatchView, { offense, los }: Scene): void {
    if (match.gameOver && this.players.size > 0) {
      for (const player of this.players.values()) {
        const dead = match.presentation.get(player.id)?.dead === true;
        const told = dead ? { dead } : { celebrating: match.session.winner === player.team };
        player.stay(dt, { told });
      }
      return;
    }
    const { extra } = this.special;
    if (extra) {
      this.act(dt, extra);
      return;
    }
    // Between two plays the match has no players. They wait in the huddle, whatever comes next.
    const live = match.mode === 'PICK' ? null : match.live;
    if (live && live !== this.lined) {
      this.lined = live;
      this.formation = new Formation(match);
    }
    if (match.mode === 'PRE_SNAP') this.sinceSnap = 0;
    // while a tackle holds the match nobody moves, nor slips into his lane
    else if (!live?.isHitStopActive()) this.sinceSnap = match.liveElapsed;
    const spots = live ? this.lineUp(live, los) : huddleSpots(offense, los);
    const known = new Set(spots.map((spot) => spot.id));
    for (const id of this.players.keys()) if (!known.has(id)) this.players.delete(id);
    const breaking = match.mode === 'PRE_SNAP';
    let set = breaking;
    spots.forEach((spot, i) => {
      let player = this.players.get(spot.id);
      if (!player) {
        player = new Player(spot);
        this.players.set(spot.id, player);
      }
      if (!live || breaking) {
        const there = player.jog(spot, dt, breaking ? BREAK_HASTE : 1);
        set &&= there;
        return;
      }
      const state = live.actors[i]!;
      const told = match.presentation.get(spot.id);
      const passing = spot.id === live.carrier.id ? this.throwing(match) : null;
      player.track(spot, dt, { state, passing, ...(told ? { told } : {}) });
    });
    this.set = set;
  }

  /** Everybody does what the try for the extra point asks of him. */
  private act(dt: number, extra: ExtraPoint): void {
    for (const spot of extra.spots) {
      const player = this.players.get(spot.id) ?? new Player(spot);
      this.players.set(spot.id, player);
      const told = extra.toldOf(spot.id);
      player.track(spot, dt, told ? { told } : {});
    }
  }

  private throwing(match: MatchView): 'aim' | 'throw' | null {
    if (!match.isPassPlay || match.mode !== 'LIVE') return null;
    if (match.ballFlight) return match.liveElapsed <= match.passingUntil ? 'throw' : null;
    return match.windowsOpen ? 'aim' : null;
  }

  /** The player with the ball, and his hand if his drawing knows it. */
  private holder(match: MatchView): Holder | null {
    const { extra } = this.special;
    const id = extra ? extra.carrier : match.ballHolderId;
    const player = id ? this.players.get(id) : undefined;
    if (!player) return null;
    const { book } = this.teams[player.team].dressed(player.position);
    const { hold } = book.drawing(player.pose, 0);
    if (!hold) return { player, hand: null };
    const pixels = this.stage.actionScale;
    const upright = player.move === 'aim' || player.move === 'throw';
    const grip = gripOf(upright ? 'upright' : 'lying');
    return { player, hand: { u: hold.x / pixels, lift: (-hold.y - grip) / pixels } };
  }

  /** Where the camera looks: the ball, and downfield of a passer who is still waiting. */
  private lookAt(match: MatchView, line: number): FollowTarget {
    if (match.gameOver && this.target) return { ...this.target, vu: 0, vw: 0 };
    const { extra } = this.special;
    if (extra) return extra.target(this.ball);
    if (match.mode === 'PICK' || !match.live) return { u: 0, w: line, vu: 0, vw: 0 };
    if (match.mode === 'PRE_SNAP') {
      // Everybody is in the picture, also a kicker who stands far behind the line.
      const back = Math.min(...match.live.actors.map((actor) => actor.x));
      return { u: 0, w: line + Math.min(-2.2, back + BEHIND), vu: 0, vw: 0 };
    }
    if (match.ballFlight) {
      const { fromX, fromY, toX, toY, dur } = match.ballFlight;
      const [vu, vw] = [(toY - fromY) / dur, (toX - fromX) / dur];
      return { u: this.ball.u, w: this.ball.w, vu, vw };
    }
    const runner = this.players.get(match.live.carrier.id);
    if (!runner || match.mode === 'BANNER') {
      return { u: this.ball.u, w: this.ball.w, vu: 0, vw: 0 };
    }
    const waiting = match.isPassPlay && runner.w < line;
    if (waiting) return { u: runner.u * 0.7, w: runner.w + BEHIND, vu: 0, vw: 0 };
    return { u: runner.u, w: runner.w, vu: runner.vu, vw: runner.vw };
  }

  private *bodies(match: MatchView): Generator<Upright> {
    const { live } = match;
    const inPlay = match.mode === 'LIVE' || match.mode === 'PRE_SNAP';
    const defenders = live?.actors.filter((actor) => actor.side === 'DEFENSE') ?? [];
    const carrier = live?.carrier.id;
    const steered = defenders[match.highlightDefender]?.id ?? carrier;
    const hunted = match.mode === 'LIVE' && !match.ballFlight && carrier !== steered && carrier;
    const stamina = live?.actors.find(({ id }) => id === steered)?.stamina ?? 1;
    const shrouded = (match.nastySnap?.shroudRemaining ?? 0) > 0;
    const badges = receiverBadges(match);
    for (const player of this.players.values()) {
      const { book, kit } = this.teams[player.team].dressed(player.position);
      const pose = player.pose;
      const badge = badges.get(player.id);
      yield {
        id: player.id,
        u: player.u,
        w: player.w,
        kit,
        shadow: 'body',
        drawing: (size) => book.drawing(pose, Math.min(size, SMALLEST)),
        ghost: shrouded && player.side === 'DEFENSE',
        ...(inPlay && player.id === steered ? { ring: RINGS.you, ringShare: stamina } : {}),
        ...(player.id === hunted ? { ring: RINGS.carrier } : {}),
        ...(badge ? { badge } : {}),
      };
    }
  }

  private playEnded(match: MatchView): void {
    const { stage, arena } = this;
    const spot = { u: this.ball.u, w: this.ball.w };
    const hurt = [...match.presentation.values()].some((told) => told.dead);
    const downed = [...match.presentation.values()].some((told) => told.downed);
    const flash = { u: spot.u, w: spot.w - 0.3, lift: 2.2 };
    if (hurt) stage.hit('casualty', flash);
    else if (downed) stage.hit('tackle', flash);
    this.weather.tackle(spot);
    const loud = { TOUCHDOWN: 1, TURNOVER: 0.8, FUMBLE: 0.8, CASUALTY: 0.75 } as const;
    arena.crowd.roar(loud[match.bannerKind as keyof typeof loud] ?? 0.25);
  }
}
