/**
 * The camera: follows the ball or puck, looks ahead of it, slows down before the edge of the
 * stadium and only ever moves by whole pixels.
 *
 * The point it follows rests on the anchor line of the free part of the picture (what the score
 * bar and touch controls do not cover). Small moves inside the slack do not move the camera at
 * all, so a shuffling player does not make the field tremble.
 */
import type { GroundCamera, GroundPoint, GroundView } from './groundView';

/** Ground that may be shown, in ground units. */
export interface CameraBounds {
  readonly minU: number;
  readonly maxU: number;
  readonly minW: number;
  readonly maxW: number;
}

/** Parts of the picture covered by the interface, in game pixels. */
export interface PictureInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export const NO_INSETS: PictureInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface FollowSettings {
  /** Where the followed point rests, from the top (0) to the bottom (1) of the free picture. */
  readonly anchor: number;
  /** Seconds of the target's speed to look ahead. */
  readonly lookAhead: number;
  /** Most units to look ahead. */
  readonly maxLead: GroundPoint;
  /** Moves smaller than this do not move the camera. */
  readonly slack: GroundPoint;
  /** How fast the camera closes in; higher is snappier. */
  readonly stiffness: number;
  /** Units before a limit at which the camera starts to slow down. */
  readonly softness: number;
}

export interface FollowTarget {
  readonly u: number;
  readonly w: number;
  /** Speed in units per second. */
  readonly vu: number;
  readonly vw: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Follow `value` up to `soft` before each limit, then ever more slowly, never past it. */
export function softClamp(value: number, lo: number, hi: number, soft: number): number {
  if (lo >= hi) return (lo + hi) / 2;
  const room = Math.min(soft, (hi - lo) / 2);
  if (room <= 0) return clamp(value, lo, hi);
  if (value > hi - room) return hi - room * Math.exp(-(value - (hi - room)) / room);
  if (value < lo + room) return lo + room * Math.exp(-(lo + room - value) / room);
  return value;
}

/** Slower than this (units per second) for `CALM_SECONDS` counts as standing still. */
const CALM_SPEED = 1.2;
const CALM_SECONDS = 0.3;

/**
 * What one axis is heading for. At rest it ignores moves inside the slack; once the target leaves
 * the slack it follows exactly, until the target has been calm for a moment.
 */
class Goal {
  value = 0;
  private following = false;
  private calm = 0;
  private last = 0;

  jump(to: number): void {
    this.value = to;
    this.last = to;
    this.following = false;
    this.calm = 0;
  }

  aim(want: number, slack: number, dt: number): void {
    const moved = Math.abs(want - this.last);
    this.last = want;
    if (!this.following && Math.abs(want - this.value) <= slack) return;
    this.following = true;
    this.value = want;
    this.calm = moved > CALM_SPEED * dt ? 0 : this.calm + dt;
    if (this.calm < CALM_SECONDS) return;
    this.following = false;
    this.calm = 0;
  }
}

/** One axis of motion: a critically damped spring, exact for any frame time. */
class Glide {
  value = 0;
  speed = 0;

  jump(to: number): void {
    this.value = to;
    this.speed = 0;
  }

  step(goal: number, stiffness: number, dt: number): void {
    const offset = this.value - goal;
    const pull = this.speed + offset * stiffness;
    const decay = Math.exp(-stiffness * dt);
    this.value = goal + (offset + pull * dt) * decay;
    this.speed = (this.speed - pull * stiffness * dt) * decay;
  }
}

export class FollowCamera {
  private view: GroundView;
  private bounds: CameraBounds;
  private settings: FollowSettings;
  private insets: PictureInsets;
  /** The ground point on the anchor line, before rounding. */
  private readonly u = new Glide();
  private readonly w = new Glide();
  private readonly goalU = new Goal();
  private readonly goalW = new Goal();
  private current: GroundCamera = { u: 0, w: 0 };

  constructor(
    view: GroundView,
    bounds: CameraBounds,
    settings: FollowSettings,
    insets: PictureInsets = NO_INSETS,
  ) {
    this.view = view;
    this.bounds = bounds;
    this.settings = settings;
    this.insets = insets;
  }

  /** Whole-pixel camera of the last update. */
  get camera(): GroundCamera {
    return this.current;
  }

  /** The ground point the camera is centred on. */
  get focus(): GroundPoint {
    return { u: this.u.value, w: this.w.value };
  }

  /** Adopt a new picture size and keep looking at the same spot. */
  resize(view: GroundView, insets: PictureInsets = this.insets): void {
    this.view = view;
    this.insets = insets;
    this.place();
  }

  /** Change how the camera behaves, for example between a run and a pass. */
  tune(settings: FollowSettings): void {
    this.settings = settings;
  }

  /** Cut to the target without a move. */
  jumpTo(target: FollowTarget): GroundCamera {
    const want = this.wanted(target);
    this.goalU.jump(want.u);
    this.goalW.jump(want.w);
    const end = this.limited(want);
    this.u.jump(end.u);
    this.w.jump(end.w);
    return this.place();
  }

  update(target: FollowTarget, dt: number): GroundCamera {
    const { slack, stiffness } = this.settings;
    const want = this.wanted(target);
    const time = clamp(dt, 0, 0.1);
    this.goalU.aim(want.u, slack.u, time);
    this.goalW.aim(want.w, slack.w, time);
    const end = this.limited({ u: this.goalU.value, w: this.goalW.value });
    this.u.step(end.u, stiffness, time);
    this.w.step(end.w, stiffness, time);
    return this.place();
  }

  private wanted(target: FollowTarget): GroundPoint {
    const { lookAhead, maxLead } = this.settings;
    return {
      u: target.u + clamp(target.vu * lookAhead, -maxLead.u, maxLead.u),
      w: target.w + clamp(target.vw * lookAhead, -maxLead.w, maxLead.w),
    };
  }

  private anchorLine(): number {
    const { top, bottom } = this.insets;
    const free = Math.max(1, this.view.height - top - bottom);
    return clamp(Math.round(top + this.settings.anchor * (free - 1)), 0, this.view.height - 1);
  }

  /** The goal, held inside the ground that may be shown. */
  private limited(goal: GroundPoint): GroundPoint {
    const { softness } = this.settings;
    const line = this.anchorLine();
    const { left, right, bottom } = this.insets;
    const scale = this.view.scale[line]!;
    const toLeft = (this.view.width / 2 - left) / scale;
    const toRight = (this.view.width / 2 - right) / scale;
    const behind = this.view.ahead[line]!;
    const beyond = this.view.ahead[Math.max(0, this.insets.top)]! - behind;
    // Under the touch controls more may show: only the free part has to end at the near limit.
    const covered = this.view.ahead[clamp(this.view.height - 1 - bottom, 0, this.view.height - 1)]!;
    return {
      u: softClamp(goal.u, this.bounds.minU + toLeft, this.bounds.maxU - toRight, softness),
      w: softClamp(
        goal.w,
        this.bounds.minW + behind - covered,
        this.bounds.maxW - beyond,
        softness,
      ),
    };
  }

  private place(): GroundCamera {
    const behind = this.view.ahead[this.anchorLine()]!;
    this.current = this.view.snap({ u: this.u.value, w: this.w.value - behind });
    return this.current;
  }
}
