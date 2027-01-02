/**
 * Kicks and tries for the extra point. The match knows only how they end; how they get there is shown
 * by the stage alone. This keeps track of the one that is on right now.
 */
import type { PlayResult, TeamId } from '../sim/index';
import type { BallPlace } from './ball';
import { ExtraPoint, type Try } from './extraPoint';
import { Kick, type Posts } from './kick';
import type { MatchView } from './matchView';

/** Yards of the step through a kicked ball. */
const STEP = 1.2;
/** How loud the crowd gets when it knows how a kick ended. */
const CHEER = { good: 1, bad: 0.3 };

export class SpecialTeams {
  /** The ball is on its way after a kick. */
  private kick: Kick | null = null;
  /** Both teams try for the extra point. */
  extra: ExtraPoint | null = null;
  private cheer = 0;

  /**
   * Let time pass. `decided` hears how loud the crowd gets as soon as everybody knows how it ended,
   * and what there is to see: a ball between the posts, or a runner who was stopped. Returns whether a
   * try has just begun: the picture cuts to it.
   */
  follow(
    dt: number,
    match: Pick<MatchView, 'mode' | 'patChoice'>,
    begin: () => ExtraPoint,
    decided: (cheer: number, moment: 'goal' | 'stopped' | null) => void,
  ): boolean {
    const { kick, extra } = this;
    if (match.mode !== 'BANNER') this.kick = this.extra = null;
    if (kick) kick.clock += dt;
    extra?.update(dt);
    if (this.cheer && (kick ? kick.clock >= kick.seconds : extra?.told)) {
      const good = this.cheer === CHEER.good;
      const ran = typeof extra?.carrier === 'string';
      decided(this.cheer, ran ? (good ? null : 'stopped') : good ? 'goal' : null);
      this.cheer = 0;
    }
    if (!match.patChoice || this.extra) return false;
    this.kick = null;
    this.extra = begin();
    return true;
  }

  /**
   * The ball is dead. Returns for how many seconds a kick is still in the air. `landing` is where the
   * other team gets a punt.
   */
  whistle(
    { kind, fumble, fieldGoalGood }: PlayResult,
    ball: BallPlace,
    landing: number,
    posts: Posts,
  ): number {
    if (fumble || (kind !== 'PUNT' && kind !== 'FIELD_GOAL')) return 0;
    this.kick =
      kind === 'PUNT' ? Kick.punt(ball, landing) : Kick.atGoal(ball, posts, fieldGoalGood);
    this.cheer = fieldGoalGood ? CHEER.good : CHEER.bad;
    return this.kick.seconds;
  }

  /** The try begins. Returns the seconds until everybody knows how it ends. */
  attempt(kind: Try, good: boolean, offense: TeamId, posts: Posts): number {
    this.extra ??= new ExtraPoint(offense, posts);
    this.cheer = good ? CHEER.good : CHEER.bad;
    return this.extra.begin(kind, good);
  }

  /** The ball while nobody carries it: on its way, or held for a kick. */
  get ball(): BallPlace | null {
    if (this.kick) return this.kick.place;
    return this.extra?.carrier === null ? this.extra.ball : null;
  }

  /** The ball has left a foot. */
  get kicked(): boolean {
    return this.kick !== null || this.extra?.kicked === true;
  }

  /** How far whoever has kicked has stepped through the ball, in yards. */
  get step(): number {
    return this.kick ? Math.min(STEP, this.kick.clock * 7) : 0;
  }
}
