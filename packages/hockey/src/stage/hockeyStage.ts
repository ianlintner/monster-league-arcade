/**
 * The hockey match on the stage: reads the running match and shows it, with the goal the player
 * attacks at the top. It never changes the match.
 */
import {
  Stage,
  drawnFrame,
  makeKit,
  toPicture,
  type FollowTarget,
  type Kit,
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

const RING = toPicture(0x24ffff);
/** w pale rim: melts into the ice but stands out on bodies; o edge, t top, h glint, s side. */
const PUCK_KIT = makeKit([0xdbffff, 0x000000, 0x242449, 0xffdb6d, 0x240024]);
const PUCK = [
  [
    '...wwwww...',
    '.wwoooooww.',
    'wootthhtoow',
    'wotttttttow',
    'wsootttoosw',
    '.wsssssssw.',
    '..wwwwwww..',
  ],
  ['..wwwww..', '.wooooow.', 'wotthhtow', 'wottttttow', 'wssooossw', '.wwsssww.', '...www...'],
  ['..wwww..', '.woooow.', 'wotthtow', 'wottttow', 'wssoossw', '.wwwwww.'],
  ['..www..', '.wooow.', 'wothtow', 'wsooosw', '.wwwww.'],
].map((art) => ({
  frame: drawnFrame(art, { w: 1, o: 2, t: 3, h: 4, s: 5 }),
  flip: false,
}));
/** A shot leaves a streak on the ice, newest piece first. */
const STREAK = [0x242449, 0x2449b6, 0x496ddb, 0x6d92ff, 0x92b6ff].map(toPicture);
const STREAK_STEPS = 12;

/** How fast the puck gets from the engine's place to the blade that carries it. */
const TO_BLADE = 18;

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
  private phase: MatchState['phase'] | null = null;

  constructor(art: PropBox, teams: Readonly<Record<TeamId, HockeyTeam>>, up: TeamId) {
    this.up = up;
    this.teams = teams;
    this.arena = new CastleHall(art);
    this.stage = new Stage(this.arena, HOCKEY_LENS);
    this.weather = new RinkWeather(this.stage.particles);
  }

  fit(picture: Picture, insets?: PictureInsets): void {
    this.stage.fit(picture, insets);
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
      const cheering = match.phase === 'GOAL' && this.scorer === skater.team;
      view.settle(seen, cheering, dt);
    }
    this.movePuck(dt, match, seen);
    const start = this.phase === null;
    this.phase = match.phase;
    const target = this.lookAt(match);
    if (start) this.stage.follow.jumpTo(target);
    this.weather.blow(dt, this.cast, this.stage.view, this.stage.camera);
    this.arena.crowd.calmDown(dt);
    this.stage.move(dt, target);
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
        impact.hit('crunch');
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
        this.weather.goal({ u: 0, w: event.team === this.up ? FAR_GOAL : NEAR_GOAL });
        break;
      case 'save':
      case 'post':
        impact.hit('tackle');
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

  draw(controlled: string | null): void {
    this.stage.draw([...this.bodies(controlled)], (picture) => this.drawStreak(picture));
  }

  private movePuck(dt: number, match: MatchState, seen: { u: number; w: number }): void {
    const carrier = match.puck.carrier ? this.skaters.get(match.puck.carrier) : undefined;
    const goal = carrier && match.phase === 'PLAY' ? carrier.blade : seen;
    const keep = Math.exp(-dt * (carrier ? TO_BLADE : 40));
    const [u, w] = [this.puck.u, this.puck.w];
    this.puck.u = goal.u + (u - goal.u) * keep;
    this.puck.w = goal.w + (w - goal.w) * keep;
    if (dt <= 0) return;
    this.puck.vu = (this.puck.u - u) / dt;
    this.puck.vw = (this.puck.w - w) / dt;
    if (match.puck.shotActive) this.streak.unshift({ u, w });
    else this.streak.pop();
    this.streak.length = Math.min(this.streak.length, STREAK_STEPS);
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

  private lookAt(match: MatchState): FollowTarget {
    if (match.phase === 'PLAY') return this.puck;
    if (match.phase === 'GOAL') return { u: this.puck.u, w: this.puck.w, vu: 0, vw: 0 };
    return { u: 0, w: LENGTH / 2, vu: 0, vw: 0 };
  }

  private *bodies(controlled: string | null): Generator<Upright> {
    for (const skater of this.skaters.values()) {
      const { book, kit } = this.teams[skater.team];
      const pose = skater.pose;
      yield {
        id: skater.id,
        u: skater.u,
        w: skater.w,
        kit,
        shadow: 'body',
        drawing: (size) => book.drawing(pose, size),
        ...skater.gear,
        ...(skater.id === controlled ? { ring: RING } : {}),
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
      drawing: (size) => PUCK[size]!,
    };
  }
}
