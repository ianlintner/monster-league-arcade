/**
 * The hockey match on the stage: reads the running match and shows it, with the goal the player
 * attacks at the top. It never changes the match.
 */
import {
  NO_INSETS,
  RINGS,
  RING_EDGE,
  Stage,
  colourTable,
  drawnFrame,
  makeKit,
  toPicture,
  type Kit,
  type Layer,
  type Picture,
  type PictureInsets,
  type PropBox,
  type SpriteBook,
  type Upright,
} from '@monster-league/shared-core/stage';
import type { MatchState, SimEvent, Skater, TeamId } from '../sim/types';
import { CastleHall, HOCKEY_LENS } from './castle';
import { FAR_GOAL, LENGTH, NEAR_GOAL, toView } from './rinkShape';
import { SkaterView } from './skaters';
import { RinkWeather } from './rinkWeather';

export interface HockeyTeam {
  readonly book: SpriteBook;
  readonly kit: Kit;
  /** Colour of the gloves, as 0xRRGGBB. */
  readonly gloves: number;
}

/** w glowing rim, so it stands out on ice, skates and shadows; o edge, t top, h glint, s side. */
const PUCK_KIT = makeKit([0xffdb49, 0x000000, 0x242449, 0xffffb6, 0x490024]);
const PUCK = [
  [
    '....wwwww....',
    '..wwoooooww..',
    '.woottthhtow.',
    'wotttttttttow',
    'wsootttttoosw',
    'wssooooooossw',
    '.wsssssssssw.',
    '..wwwwwwwww..',
  ],
  [
    '...wwwww...',
    '.wwoooooww.',
    'wootthhtoow',
    'wotttttttow',
    'wsootttoosw',
    '.wsssssssw.',
    '..wwwwwww..',
  ],
  ['..wwwww..', '.wooooow.', 'wotthhtow', 'wotttttow', 'wssooossw', '.wwsssww.', '...www...'],
  ['..wwww..', '.woooow.', 'wotthtow', 'wottttow', 'wssoossw', '.wwwwww.'],
].map((art) => ({
  frame: drawnFrame(art, { w: 1, o: 2, t: 3, h: 4, s: 5 }),
  flip: false,
}));
/** A shot leaves a streak on the ice, newest piece first. */
const STREAK = [0xffffdb, 0xffdb49, 0xff9224, 0xdb496d, 0xb692db].map(toPicture);
const STREAK_STEPS = 12;

/** The goal light: red on the ice around the net, on and off. */
const GOAL_LIGHT = colourTable((r, g, b) => [r + 2, g * 0.45, b * 0.5 + 0.6]);
const GOAL_LIGHT_SECONDS = 2.6;
/** Feet behind the goal line at which the puck comes to rest in the net. */
const IN_NET = 1.8;

/** How fast the puck gets from the engine's place to the blade that carries it. */
const TO_BLADE = 18;
/**
 * The most feet a second the puck is seen to move, twice as fast as the hardest shot. The rules put
 * it on the face-off spot at once; nobody could follow that, so here it slides there, and the
 * camera with it.
 */
const QUICKEST = 120;

/** Lines at the lower edge that stay free for the prompts, so the action is not behind them. */
const PROMPTS = 16;

/** Where a skater is between two ticks of the engine. */
export type Between = (skater: Skater) => { x: number; y: number };

export class HockeyStage {
  readonly arena: CastleHall;
  readonly stage: Stage;
  /** The team that attacks up the screen. */
  readonly up: TeamId;
  private readonly teams: Readonly<Record<TeamId, HockeyTeam>>;
  private readonly skaters = new Map<string, SkaterView>();
  private readonly weather: RinkWeather;
  private puck = { u: 0, w: LENGTH / 2, vu: 0, vw: 0 };
  /** Where a shot was in the last frames, newest first. */
  private streak: { u: number; w: number }[] = [];
  private scorer: TeamId | null = null;
  /** Where the last goal fell, and how long its light still flashes. */
  private light = { w: 0, left: 0 };
  private phase: MatchState['phase'] | null = null;
  /** The skater with the puck. */
  private carrier: string | null = null;
  /** Nobody has the puck, and it is not a shot. */
  private loose = false;

  constructor(art: PropBox, teams: Readonly<Record<TeamId, HockeyTeam>>, up: TeamId) {
    this.up = up;
    this.teams = teams;
    this.arena = new CastleHall(art);
    this.stage = new Stage(this.arena, HOCKEY_LENS);
    this.weather = new RinkWeather(this.stage.particles);
  }

  resize(picture: Picture, insets: PictureInsets = NO_INSETS): void {
    this.stage.resize(picture, { ...insets, bottom: insets.bottom + PROMPTS });
  }

  /** Everybody on the ice, as shown. */
  get cast(): readonly SkaterView[] {
    return [...this.skaters.values()];
  }

  /** The puck as shown. */
  get puckSpot(): { u: number; w: number } {
    return { u: this.puck.u, w: this.puck.w };
  }

  /** Let `dt` seconds pass after the engine has moved. */
  update(dt: number, match: MatchState, between: Between, puck: { x: number; y: number }): void {
    const seen = toView(puck.x, puck.y, this.up);
    const gliding = match.phase === 'FACEOFF';
    for (const skater of match.players) {
      if (skater.penaltyBox > 0) {
        this.skaters.delete(skater.id);
        continue;
      }
      const at = between(skater);
      const spot = toView(at.x, at.y, this.up);
      let view = this.skaters.get(skater.id);
      if (!view) {
        const { id, team, role } = skater;
        const gloves = toPicture(this.teams[team].gloves);
        view = new SkaterView({ id, team, role, up: team === this.up, gloves }, spot);
        this.skaters.set(skater.id, view);
      }
      if (gliding) view.walkTo(spot.u, spot.w, dt);
      else view.follow(spot.u, spot.w, dt);
      const cheering =
        (match.phase === 'GOAL' && this.scorer === skater.team) ||
        (match.phase === 'MATCH_END' && match.winner === skater.team);
      view.settle(seen, cheering, dt);
    }
    this.movePuck(dt, match, seen);
    const start = this.phase === null;
    this.phase = match.phase;
    this.carrier = match.phase === 'PLAY' ? match.puck.carrier : null;
    this.loose = match.phase === 'PLAY' && !match.puck.carrier && !match.puck.shotActive;
    // Wherever the puck is, the camera is, also while the play stands still.
    const { u, w } = this.puck;
    const target = match.phase === 'PLAY' ? this.puck : { u, w, vu: 0, vw: 0 };
    if (start) this.stage.follow.jumpTo(target);
    this.weather.blow(dt, this.cast, this.stage.view, this.stage.camera);
    this.light.left -= dt;
    this.arena.crowd.calmDown(dt);
    this.stage.move(dt, target, this.puck);
  }

  /** Something happened in the match. */
  event(event: SimEvent): void {
    const { impact } = this.stage;
    const { crowd } = this.arena;
    const by = event.player ? this.skaters.get(event.player) : undefined;
    switch (event.kind) {
      case 'shot':
      case 'pass':
        by?.swingStick();
        if (event.kind === 'shot') crowd.roar(0.35);
        if (by) this.weather.spray(by, 6, { u: 0, w: 1 });
        break;
      case 'check': {
        const victim = event.detail ? this.skaters.get(event.detail) : undefined;
        victim?.knockDown();
        const at = victim && by ? { u: (victim.u + by.u) / 2, w: (victim.w + by.w) / 2 } : victim;
        if (at) this.stage.hit('crunch', { u: at.u, w: at.w - 0.5, lift: 4.6 });
        crowd.roar(0.6);
        if (victim) {
          const away = by ? { u: victim.u - by.u, w: victim.w - by.w } : { u: 0, w: 1 };
          this.weather.spray(victim, 22, away);
        }
        break;
      }
      case 'goal':
        this.scorer = event.team ?? null;
        impact.hit('casualty');
        crowd.roar(1);
        this.light = {
          w: event.team === this.up ? FAR_GOAL : NEAR_GOAL,
          left: GOAL_LIGHT_SECONDS,
        };
        this.weather.goal({ u: 0, w: this.light.w });
        break;
      case 'save':
      case 'post':
        this.stage.hit('tackle', { u: this.puck.u, w: this.puck.w - 0.5, lift: 2 });
        crowd.roar(0.5);
        this.weather.spray(this.puck, 10, { u: 0, w: 0 });
        break;
      case 'board_rebound':
        this.weather.spray(this.puck, 5, { u: 0, w: 0 });
        break;
      default:
    }
  }

  /** Fill the air in view with snow up to `amount` particles. */
  flurry(amount: number): number {
    const { particles, camera } = this.stage;
    this.weather.flurry(amount - particles.count, camera);
    return particles.count;
  }

  /**
   * Draw the picture. `steered` are the skaters of the first and of the second player, `words`
   * writes the interface, which must not hide the puck.
   */
  draw(steered: readonly (string | null)[], words?: Layer): void {
    const light: Layer = (picture) => {
      this.drawGoalLight(picture);
      this.drawStreak(picture);
      if (this.loose) this.drawLooseLight(picture);
    };
    this.stage.draw([...this.bodies(steered)], light, words);
  }

  private movePuck(dt: number, match: MatchState, seen: { u: number; w: number }): void {
    const carrier = match.puck.carrier ? this.skaters.get(match.puck.carrier) : undefined;
    const goal =
      match.phase === 'GOAL'
        ? { u: seen.u, w: Math.max(NEAR_GOAL - IN_NET, Math.min(FAR_GOAL + IN_NET, seen.w)) }
        : carrier && match.phase === 'PLAY'
          ? carrier.blade
          : seen;
    const { u, w } = this.puck;
    const [du, dw] = [goal.u - u, goal.w - w];
    const most = QUICKEST * dt;
    const glide = 1 - Math.exp(-dt * (carrier ? TO_BLADE : 40));
    const share = Math.min(glide, most / (Math.hypot(du, dw) || 1));
    this.puck.u = u + du * share;
    this.puck.w = w + dw * share;
    if (dt <= 0) return;
    this.puck.vu = (this.puck.u - u) / dt;
    this.puck.vw = (this.puck.w - w) / dt;
    if (match.puck.shotActive) this.streak.unshift({ u, w });
    else this.streak.pop();
    this.streak.length = Math.min(this.streak.length, STREAK_STEPS);
  }

  private drawGoalLight(picture: Picture): void {
    const { w, left } = this.light;
    // Players who ask for less motion get a steady light.
    const calm = this.stage.impact.reducedMotion;
    if (left <= 0 || (!calm && Math.floor(left * 7) % 2 === 1)) return;
    const { x, y } = this.stage.floor.stand(0, w, this.stage.camera);
    picture.glow(x, y, 96, 40, GOAL_LIGHT);
  }

  /** Around a puck that nobody has: a pulsing light on the ice shows where to go. */
  private drawLooseLight(picture: Picture): void {
    const { floor, camera, time } = this.stage;
    const { x, y } = floor.stand(this.puck.u, this.puck.w, camera);
    picture.ring(x, y, 11 + Math.round(Math.sin(time * 9) * 2), RINGS.carrier, RING_EDGE);
  }

  /** The streak behind a shot, as strokes on the ice. */
  private drawStreak(picture: Picture): void {
    const { floor, camera } = this.stage;
    let from = floor.stand(this.puck.u, this.puck.w, camera);
    this.streak.forEach(({ u, w }, i) => {
      const to = floor.stand(u, w, camera);
      const share = i / STREAK_STEPS;
      const colour = STREAK[Math.floor(share * STREAK.length)]!;
      picture.stroke(from, to, colour, share < 0.35 ? 3 : share < 0.7 ? 2 : 1);
      from = to;
    });
  }

  private *bodies(steered: readonly (string | null)[]): Generator<Upright> {
    const [you, other] = steered;
    for (const skater of this.skaters.values()) {
      const { book, kit } = this.teams[skater.team];
      const pose = skater.pose;
      const ring =
        skater.id === you
          ? RINGS.you
          : skater.id === other
            ? RINGS.other
            : skater.id === this.carrier && RINGS.carrier;
      yield {
        id: skater.id,
        u: skater.u,
        w: skater.w,
        kit,
        shadow: 'body',
        drawing: (size) => book.drawing(pose, size),
        ...skater.gear,
        ...(ring ? { ring } : {}),
      };
    }
    yield {
      id: 'puck',
      u: this.puck.u,
      w: this.puck.w,
      kit: PUCK_KIT,
      shadow: 'spot',
      bright: true,
      onTop: true,
      halo: RINGS.carrier,
      drawing: (size) => PUCK[size]!,
    };
  }
}
