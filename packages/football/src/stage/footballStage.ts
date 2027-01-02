/**
 * The football match on the stage: reads the running match and shows it. It never changes the
 * match; the same match drives the old look.
 */
import {
  RINGS,
  RING_EDGE,
  SIZE_STEPS,
  Stage,
  sizeStepAt,
  type BadgeFace,
  type BadgeLetter,
  type FollowTarget,
  type Layer,
  type Picture,
  type PictureInsets,
  type Upright,
  type PropBox,
} from '@monster-league/shared-core/stage';
import { CONTROLLERS_1P, isCpuControlled } from '../scenes/playerControl';
import type { PlayResult, TeamId } from '../sim/index';
import { Airborne } from './airborne';
import { ballAt, gripOf, type BallPlace } from './ball';
import { BallTrack, catchSpot, type Holder } from './ballTrack';
import { cameraTarget } from './cameraTarget';
import { Cast, type Scene } from './cast';
import { ExtraPoint, TRY_LINE, type Try } from './extraPoint';
import { FieldWords, type Label } from './fieldWords';
import { postsAt } from './goalPost';
import { FOOTBALL_LENS, Graveyard } from './graveyard';
import { hazardPlace } from './hazards';
import type { Posts } from './kick';
import type { MatchView, StageTeam } from './matchView';
import { isOpen, receiverBadges } from './receivers';
import { lineW, type Player } from './players';
import { SpecialTeams } from './specialTeams';
import { FieldWeather } from './weather';

/** Yards from the middle to the edge of the ring where a throw lands, and how much it closes in. */
const CATCH_RING = { least: 0.8, more: 1.9 };
/** Characters are drawn in four sizes; the smallest is easy to read however far away it is. */
const SMALLEST = SIZE_STEPS.length - 1;
/** Nobody jogs further than this to the next huddle: the picture cuts to it. */
const FAR = 30;
/** Yards from the near back line to a punt that nobody can bring back. */
const DEEP = 116;

type Thrown = MatchView & { readonly ballFlight: NonNullable<MatchView['ballFlight']> };
/** A press for him would do no good now. */
const closed = (match: MatchView, id: string): boolean => match.windowsOpen && !isOpen(match, id);
const isThrown = (match: MatchView): match is Thrown =>
  match.ballFlight !== null && match.live !== null;

export class FootballStage {
  readonly arena: Graveyard;
  readonly stage: Stage;
  private readonly teams: Readonly<Record<TeamId, StageTeam>>;
  private readonly everybody = new Cast();
  private readonly weather: FieldWeather;
  /** As shown; the camera cuts when another team has the ball. */
  private scene: Scene | null = null;
  private target: FollowTarget | null = null;
  private mode: MatchView['mode'] | null = null;
  private readonly track = new BallTrack();
  /** Casualties whose bones have flown already. */
  private readonly scattered = new WeakSet<object>();
  private readonly words = new FieldWords();
  /** What the device in use calls a button. */
  faceOf: (button: BadgeLetter) => BadgeFace = (label) => ({ label });
  /** What is written over the field in this picture. */
  labels: readonly Label[] = [];
  private readonly special = new SpecialTeams();
  /** A throw, from the hand to the end of the play. */
  private air: Airborne | null = null;
  /** What had happened to the ball by the last frame. */
  private before = { kicked: false, touched: false };
  constructor(art: PropBox, teams: Readonly<Record<TeamId, StageTeam>>) {
    this.teams = teams;
    this.arena = new Graveyard(art, teams.home.zone, teams.away.zone);
    this.stage = new Stage(this.arena, FOOTBALL_LENS);
    this.weather = new FieldWeather(this.stage.particles);
  }

  /** The match starts over: nothing that was written about the old one stays. */
  forget(): void {
    this.words.clear();
    this.labels = [];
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
      () => {
        const { offense } = this.sceneOf(match);
        const computer = isCpuControlled(match.controllers ?? CONTROLLERS_1P, offense);
        return new ExtraPoint(offense, this.posts, computer);
      },
      (cheer, moment) => {
        arena.crowd.roar(cheer);
        if (moment === 'stopped') stage.hit('tackle', { ...this.ball, lift: 2 });
        if (moment !== 'goal') return;
        arena.score();
        this.weather.sparks(this.ball);
        this.everybody.kicked(this.ball);
      },
    );
    const scene = this.sceneOf(match);
    const { offense, los } = scene;
    const line = lineW(los);
    const far = match.mode === 'PICK' && Math.abs(this.ball.w - line) > FAR;
    const cut = far || tries || offense !== this.scene?.offense;
    if (cut) this.everybody.clear();
    this.scene = scene;
    const defense: TeamId = offense === 'home' ? 'away' : 'home';
    arena.kicking = this.special.extra !== null || match.isKickPlay;
    arena.marks = {
      scrimmage: line,
      firstDown: match.live && match.firstDownFieldX < 110 ? match.firstDownFieldX : null,
      // Every team defends the far end zone: the painted zones change ends with the ball.
      near: this.teams[offense].zone,
      far: this.teams[defense].zone,
    };

    if (cut || (match.mode !== 'LIVE' && match.mode !== 'BANNER')) this.air = null;
    if (isThrown(match)) this.air ??= new Airborne(match);
    this.air?.update(dt, match.ballFlight);
    const { extra, step } = this.special;
    this.everybody.move(dt, match, scene, { extra, air: this.air, step });
    const before = this.ball;
    this.contact(this.special.kicked, this.air?.touched === true);
    const loose = this.special.ball ?? this.air?.tipped;
    if (loose) this.track.place = loose;
    else
      this.track.update(
        dt,
        match,
        line,
        this.holder(match, cut),
        cut,
        this.everybody.middle,
        this.air,
      );
    const flew = before.how === 'flying' && this.ball.how === 'flying';
    if (flew && (match.ballFlight || loose)) this.weather.trail(before, this.ball);
    const target = cameraTarget(match, {
      ball: this.ball,
      line,
      last: this.target,
      extra,
      runner: this.everybody.get(this.air?.thief ?? match.live?.carrier.id),
      thrown: !this.air?.touched,
    });
    this.target = target;
    if (cut) stage.follow.jumpTo(target, this.ball);
    this.watchHazards(dt, match);
    if (this.mode === 'LIVE' && match.mode === 'BANNER') this.playEnded(match);
    this.mode = match.mode;
    this.weather.blow(dt, this.everybody.all, stage.view, stage.camera);
    arena.crowd.calmDown(dt);
    stage.move(dt, target, this.ball);
  }

  /** A foot has met the ball, or a hand that it was not meant for: that has to be seen. */
  private contact(kicked: boolean, touched: boolean): void {
    const { before } = this;
    this.before = { kicked, touched };
    if (kicked && !before.kicked) this.weather.tackle(this.ball);
    if ((kicked && !before.kicked) || (touched && !before.touched))
      this.stage.hit('tackle', { ...this.ball, lift: this.ball.lift + 0.3 });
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
    return this.everybody.all;
  }

  /** Everybody stands where the play begins. */
  get set(): boolean {
    return this.everybody.set;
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
  whistle(result: PlayResult, word: string, match: MatchView, told = false): number {
    const { session } = match;
    this.words.ended(word, this.ball, told);
    // the other team counts from its own goal line, which is the far one
    const landing = result.touchback ? DEEP : lineW(100 - session.los);
    const star = this.air?.thief ?? match.ballHolderId ?? null;
    this.everybody.ended(result, match, star, this.ball);
    const wait = this.special.whistle(result, this.ball, landing, this.posts);
    return wait;
  }

  /** The try after a touchdown begins. Returns the seconds until everybody knows how it ends. */
  tryExtra(kind: Try, good: boolean): number {
    return this.special.attempt(kind, good, this.scene!.offense, this.posts);
  }

  /** The ball has left a foot. */
  get kicked(): boolean {
    return this.special.kicked;
  }

  private get posts(): Posts {
    return postsAt(this.stage.actionScale);
  }

  /** Draw the picture. `words` writes the interface, which must not hide the ball. */
  draw(match: MatchView, words?: Layer): void {
    const { arena, stage } = this;
    const traps = arena.hazards.bodies(stage.time);
    const ball = this.ball.drawn ? [] : [ballAt(this.ball, stage.time)];
    const bodies = [...traps, ...this.bodies(match), ...ball];
    const landing: Layer = (picture, camera) => {
      const spot = catchSpot(match);
      if (!spot || this.air?.touched) return;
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
      const runner = this.everybody.get(match.live?.carrier.id);
      if (match.mode !== 'LIVE' || runner?.move === 'dive') continue;
      const at = hazardPlace(mine);
      stage.hit('crunch', { ...at, lift: 1.4 });
      hazards.explode(at, stage.particles);
      arena.crowd.roar(0.7);
    }
    const far = stage.camera.w + Math.min(stage.view.ahead[0]!, 60) + 2;
    hazards.blow(dt, stage.particles, stage.camera, far);
  }

  /** The player with the ball, and his hand if his drawing knows it. */
  private holder(match: MatchView, cut: boolean): Holder | null {
    const { extra } = this.special;
    const id = extra ? extra.carrier : (this.air?.thief ?? match.ballHolderId);
    const player = this.everybody.get(id);
    if (!player) return null;
    const { book } = this.teams[player.team].dressed(player.position);
    const action = this.stage.actionScale;
    const standing = cut
      ? action
      : this.stage.floor.stand(player.u, player.w, this.stage.camera).scale;
    const pixels = standing > 0 ? standing : action;
    const size = cut
      ? 0
      : Math.min(sizeStepAt(pixels / action, undefined, FOOTBALL_LENS.borders), SMALLEST);
    const { hold } = book.drawing(player.pose, size);
    if (!hold) return { player, hand: null };
    const upright = player.move === 'aim' || player.move === 'throw';
    const grip = gripOf(upright ? 'upright' : 'lying', size);
    return {
      player,
      hand: { u: hold.x / pixels, lift: (-hold.y - grip) / pixels, ball: hold.ball },
    };
  }

  private *bodies(match: MatchView): Generator<Upright> {
    const { live } = match;
    const inPlay = match.mode === 'LIVE' || match.mode === 'PRE_SNAP';
    const defending = match.highlightDefender >= 0;
    // whoever has thrown the ball is just somebody who watches
    const mine = inPlay && (defending || !match.ballFlight);
    const { hero } = this.everybody;
    const defenders = live?.actors.filter((actor) => actor.side === 'DEFENSE') ?? [];
    const carrier = live?.carrier.id;
    const steered = defenders[match.highlightDefender]?.id ?? carrier;
    const hunted = match.mode === 'LIVE' && !match.ballFlight && carrier !== steered && carrier;
    const stamina = live?.actors.find(({ id }) => id === steered)?.stamina ?? 1;
    const shrouded = (match.nastySnap?.shroudRemaining ?? 0) > 0;
    const badges = receiverBadges(match);
    for (const player of this.everybody.all) {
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
        ...(mine && player.id === steered ? { ring: RINGS.you, ringShare: stamina } : {}),
        ...(player.id === hunted ? { ring: RINGS.carrier } : {}),
        ...(player.id === hero
          ? { ring: (player.side === 'DEFENSE') === defending ? RINGS.you : RINGS.carrier }
          : {}),
        ...(badge ? { badge, face: this.faceOf(badge), faint: closed(match, player.id) } : {}),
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
