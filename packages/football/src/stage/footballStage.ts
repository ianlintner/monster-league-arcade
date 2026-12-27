/**
 * The football match on the stage: reads the running match and shows it. It never changes the
 * match; the same match drives the old look.
 */
import {
  RINGS,
  RING_EDGE,
  Stage,
  drawText,
  textWidth,
  toPicture,
  unprojectOldScreen,
  type FollowTarget,
  type Layer,
  type Picture,
  type PictureInsets,
  type Upright,
  type PropBox,
} from '@monster-league/shared-core/stage';
import type { TeamId } from '../sim/index';
import { ballAt, gripOf, type BallPlace } from './ball';
import { BallTrack, catchSpot, type Holder } from './ballTrack';
import { FOOTBALL_LENS, Graveyard } from './graveyard';
import { hazardPlace } from './hazards';
import type { MatchView, StageTeam } from './matchView';
import { receiverBadges } from './receivers';
import { Player, huddleSpots, lineW, spotOf } from './players';
import { FieldWeather } from './weather';

const WORD_SHADOW = toPicture(0x240024);
const CASUALTY_RED = toPicture(0xff2449);
/** Yards from the middle to the edge of the ring where a throw lands, and how much it closes in. */
const CATCH_RING = { least: 0.8, more: 1.9 };
/** Nobody jogs further than this to the next huddle: the picture cuts to it. */
const FAR = 30;

/** Something to read over the field, like the damage of a hit. */
interface Word {
  readonly text: string;
  readonly u: number;
  readonly w: number;
  /** Pixels above the spot. */
  readonly above: number;
  readonly colour: number;
}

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
  private readonly track = new BallTrack();
  /** Casualties whose bones have flown already. */
  private readonly scattered = new WeakSet<object>();
  /** For the next frame that is drawn. */
  private words: Word[] = [];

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
    const scene = this.sceneOf(match);
    const { offense, los } = scene;
    const line = lineW(los);
    const far = match.mode === 'PICK' && Math.abs(this.ball.w - line) > FAR;
    const cut = far || offense !== this.scene?.offense;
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
    this.track.update(dt, match, line, this.holder(match), cut);
    if (match.ballFlight && before.how === 'flying') this.weather.trail(before, this.ball);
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

  /** Words that rise from a spot, like the damage of a hit. Returns those that go on. */
  popups<T extends { x: number; y: number; text: string; color: number; ttl: number }>(
    words: readonly T[],
    dt: number,
  ): T[] {
    for (const word of words) {
      const at = unprojectOldScreen(word.x, word.y + 20);
      const above = 46 + Math.round(12 * (1 - word.ttl));
      const colour = toPicture(word.color);
      this.words.push({ text: word.text, u: at.y - 26.5, w: at.x, above, colour });
      word.ttl -= dt;
    }
    return words.filter((word) => word.ttl > 0);
  }

  /** Players who came apart: their bones fly, their name stays a while. Returns those that go on. */
  casualties<T extends { x: number; y: number; ttl: number; label?: string }>(
    fallen: readonly T[],
    dt: number,
  ): T[] {
    for (const victim of fallen) {
      const at = unprojectOldScreen(victim.x, victim.y);
      const spot = { u: at.y - 26.5, w: at.x };
      if (!this.scattered.has(victim)) this.weather.scatter(spot);
      this.scattered.add(victim);
      if (victim.label) {
        this.words.push({ text: victim.label, ...spot, above: 62, colour: CASUALTY_RED });
      }
      victim.ttl -= dt;
    }
    return fallen.filter((victim) => victim.ttl > 0);
  }

  /** Write all words, each as a whole inside the picture. */
  private write(): void {
    const { picture, floor, camera } = this.stage;
    for (const { text, u, w, above, colour } of this.words) {
      const foot = floor.stand(u, w, camera);
      const wide = textWidth(text);
      const x = Math.max(3, Math.min(picture.width - wide - 4, foot.x - (wide >> 1)));
      const y = Math.max(16, Math.min(picture.height - 24, foot.y - above));
      drawText(picture, text, x, y, colour, WORD_SHADOW);
    }
    this.words = [];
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
      this.write();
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
    const far = stage.camera.w + stage.view.ahead[0]! + 2;
    hazards.blow(dt, stage.particles, stage.camera, far);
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
    // Between two plays the match has no players. They wait in the huddle, whatever comes next.
    const live = match.mode === 'PICK' ? null : match.live;
    const spots = live ? live.actors.map((actor) => spotOf(actor, los)) : huddleSpots(offense, los);
    const known = new Set(spots.map((spot) => spot.id));
    for (const id of this.players.keys()) if (!known.has(id)) this.players.delete(id);
    spots.forEach((spot, i) => {
      let player = this.players.get(spot.id);
      if (!player) {
        player = new Player(spot);
        this.players.set(spot.id, player);
      }
      if (!live || match.mode === 'PRE_SNAP') {
        player.jog(spot, dt);
        return;
      }
      const state = live.actors[i]!;
      const told = match.presentation.get(spot.id);
      const passing = spot.id === live.carrier.id ? this.throwing(match) : null;
      player.track(spot, dt, { state, passing, ...(told ? { told } : {}) });
    });
  }

  private throwing(match: MatchView): 'aim' | 'throw' | null {
    if (!match.isPassPlay || match.mode !== 'LIVE') return null;
    if (match.ballFlight) return match.liveElapsed <= match.passingUntil ? 'throw' : null;
    return match.windowsOpen ? 'aim' : null;
  }

  /** The player with the ball, and his hand if his drawing knows it. */
  private holder(match: MatchView): Holder | null {
    const player = match.ballHolderId ? this.players.get(match.ballHolderId) : undefined;
    if (!player) return null;
    const { hold } = this.teams[player.team].book.drawing(player.pose, 0);
    if (!hold) return { player, hand: null };
    const pixels = this.stage.actionScale;
    const upright = player.move === 'aim' || player.move === 'throw';
    const grip = gripOf(upright ? 'upright' : 'lying');
    return { player, hand: { u: hold.x / pixels, lift: (-hold.y - grip) / pixels } };
  }

  /** Where the camera looks: the ball, and downfield of a passer who is still waiting. */
  private lookAt(match: MatchView, line: number): FollowTarget {
    if (match.gameOver && this.target) return { ...this.target, vu: 0, vw: 0 };
    if (match.mode === 'PICK' || !match.live) return { u: 0, w: line - 3.6, vu: 0, vw: 0 };
    // Close to the goal line the camera leans forward to frame the end zone and the goalpost.
    const lean = 3 * Math.max(0, Math.min(1, (line - 92) / 10));
    if (match.mode === 'PRE_SNAP') return { u: 0, w: line - 0.5 + lean, vu: 0, vw: 0 };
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
    if (waiting) return { u: runner.u * 0.7, w: runner.w + 5 + lean, vu: 0, vw: 0 };
    return { u: runner.u, w: runner.w + lean, vu: runner.vu, vw: runner.vw };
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
      const { book, kit } = this.teams[player.team];
      const pose = player.pose;
      const badge = badges.get(player.id);
      yield {
        id: player.id,
        u: player.u,
        w: player.w,
        kit,
        shadow: 'body',
        drawing: (size) => book.drawing(pose, size),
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
