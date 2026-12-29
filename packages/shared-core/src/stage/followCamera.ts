/**
 * The camera: follows the ball or puck, looks ahead of it, slows down before the edge of the
 * stadium and only ever moves by whole pixels.
 *
 * The point it follows rests on the anchor line of the free part of the picture (what the score
 * bar and touch controls do not cover). Small moves inside the slack do not move the camera at
 * all, so a shuffling player does not make the field tremble. And it is on a leash: a ball that
 * runs off faster than the camera glides drags it along, so it is in view on every single frame.
 */
import type { GroundCamera, GroundPoint, GroundView } from './groundView';

/** Ground that may be shown, in ground units. */
export interface CameraBounds {
  readonly minU: number;
  readonly maxU: number;
  readonly minW: number;
  readonly maxW: number;
}

/** A corner of the picture, in game pixels. */
export interface Patch {
  readonly width: number;
  readonly height: number;
}

/** Parts of the picture covered by the interface, in game pixels. */
export interface PictureInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
  /** What the thumbs cover in the lower corners of a phone that is held sideways. */
  readonly lowerLeft?: Patch;
  readonly lowerRight?: Patch;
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
  /**
   * The furthest point ahead at which the action may rest. For a view that always has the far end
   * in the picture; any other view stops where the ground that may be shown ends.
   */
  readonly last?: number;
}

/** A while in which something covers the lower part of the picture, like cards to choose from. */
export interface Raised {
  /** The line on which the action rests meanwhile. */
  readonly line: number;
  /** Lines at the bottom that are covered. */
  readonly covered: number;
}

export interface FollowTarget {
  readonly u: number;
  readonly w: number;
  /** Speed in units per second. */
  readonly vu: number;
  readonly vw: number;
}

/** What must stay in view, and how high it is above the ground in ground units. */
export interface Kept extends GroundPoint {
  readonly lift?: number;
}

/**
 * Pixels that stay free around the spot of the ball or the puck: half its width, its height and
 * its shadow, and the five pixels by which the hardest hit shakes the picture.
 */
const ROOM = { side: 15, above: 20, below: 8 } as const;
/** Pixels beside a thumb over which the ball is lifted above it, so the camera does not jerk. */
const SLOPE = 90;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Follow `value` up to `soft` before each limit, then ever more slowly, never past it. */
function softClamp(value: number, lo: number, hi: number, soft: number): number {
  if (lo >= hi) return (lo + hi) / 2;
  const room = Math.min(soft, (hi - lo) / 2);
  if (room <= 0) return clamp(value, lo, hi);
  if (value > hi - room) return hi - room * Math.exp(-(value - (hi - room)) / room);
  if (value < lo + room) return lo + room * Math.exp(-(lo + room - value) / room);
  return value;
}

/** How fast the action moves to another line of the picture; about a second. */
const SWOOP = 5.5;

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
  /** The line on which the action rests, and how many lines at the bottom are covered. */
  private readonly line = new Glide();
  private readonly covered = new Glide();
  private raised: Raised | null = null;
  /** Lines at the bottom that something lies over without the picture being framed around it. */
  private low = 0;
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
    this.frame();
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
    this.frame();
    this.place();
  }

  /** Change how the camera behaves, for example between a run and a pass. */
  tune(settings: FollowSettings): void {
    this.settings = settings;
  }

  /** Back away until the action rests on a line above what covers the picture; null comes back. */
  raise(raised: Raised | null): void {
    this.raised = raised;
  }

  /**
   * Words over the lower edge, like those beside the keys: the picture stays as it is, but the ball
   * is not let down behind them.
   */
  keepAbove(lines: number): void {
    this.low = lines;
  }

  /** Cut to the target without a move. */
  jumpTo(target: FollowTarget, keep: Kept = target): GroundCamera {
    this.frame();
    const want = this.wanted(target);
    this.goalU.jump(want.u);
    this.goalW.jump(want.w);
    const end = this.limited(want);
    this.u.jump(end.u);
    this.w.jump(end.w);
    this.hold(keep);
    return this.place();
  }

  /** Follow the target. `keep` is what must be in view when that is something else: the ball. */
  update(target: FollowTarget, dt: number, keep: Kept = target): GroundCamera {
    const { slack, stiffness } = this.settings;
    const want = this.wanted(target);
    const time = clamp(dt, 0, 0.1);
    this.line.step(this.restLine(), SWOOP, time);
    this.covered.step(this.coveredLines, SWOOP, time);
    this.goalU.aim(want.u, slack.u, time);
    this.goalW.aim(want.w, slack.w, time);
    const end = this.limited({ u: this.goalU.value, w: this.goalW.value });
    this.u.step(end.u, stiffness, time);
    this.w.step(end.w, stiffness, time);
    this.hold(keep);
    return this.place();
  }

  /** The leash: move the camera just as far as the ball needs to be in view. */
  private hold({ u, w, lift = 0 }: Kept): void {
    const { view, insets } = this;
    const behind = view.aheadOf(this.line.value);
    let line = view.rowOf(w - this.w.value + behind);
    const toLine = (wanted: number): void => {
      line = wanted;
      this.w.value = w - view.aheadOf(wanted) + behind;
    };
    // Something in the air is drawn above its spot on the ground, further up the nearer it is.
    const tall = view.scaleAt(0) * lift;
    const taller = (view.scaleAt(1) - view.scaleAt(0)) * lift;
    const highest = (insets.top + ROOM.above + tall) / (1 - taller);
    if (line < highest) toLine(highest);
    const lowest = this.floor;
    if (line > lowest) {
      toLine(lowest);
      this.w.value = Math.max(this.w.value, this.nearLimit(behind));
    }

    const [middle, scale] = [view.width / 2, view.scaleAt(line)];
    const x = middle + (u - this.u.value) * scale;
    const held = clamp(x, insets.left + ROOM.side, view.width - insets.right - ROOM.side);
    if (held !== x) this.u.value = u - (held - middle) / scale;
    const above = Math.min(
      this.lineBeside(insets.lowerLeft, held),
      this.lineBeside(insets.lowerRight, view.width - held),
    );
    if (line > above) toLine(above);
  }

  /** The last line that is free, `gap` pixels from the side where a thumb covers the corner. */
  private lineBeside(thumb: Patch | undefined, gap: number): number {
    const free = this.floor;
    if (!thumb) return free;
    const above = this.view.height - 1 - thumb.height - ROOM.below;
    return above + (free - above) * clamp((gap - thumb.width - ROOM.side) / SLOPE, 0, 1);
  }

  /** The lowest line the ball may be on. */
  private get floor(): number {
    return Math.min(this.lastFreeLine, this.view.height - 1 - this.low) - ROOM.below;
  }

  /** Take the part of the picture that is free now, without a move. */
  private frame(): void {
    this.line.jump(this.restLine());
    this.covered.jump(this.coveredLines);
  }

  private get coveredLines(): number {
    return Math.max(this.insets.bottom, this.raised?.covered ?? 0);
  }

  private get lastFreeLine(): number {
    const last = this.view.height - 1;
    return clamp(Math.round(last - this.covered.value), Math.min(last, this.view.top + 1), last);
  }

  /** The least the camera may look at so that the free part ends at the near limit. */
  private nearLimit(behind: number): number {
    return this.bounds.minW + behind - this.view.ahead[this.lastFreeLine]!;
  }

  private wanted(target: FollowTarget): GroundPoint {
    const { lookAhead, maxLead } = this.settings;
    return {
      u: target.u + clamp(target.vu * lookAhead, -maxLead.u, maxLead.u),
      w: target.w + clamp(target.vw * lookAhead, -maxLead.w, maxLead.w),
    };
  }

  private restLine(): number {
    // on the horizon and above it there is no ground to rest on
    if (this.raised) return Math.max(this.raised.line, this.view.top + 1);
    const { top, bottom } = this.insets;
    const free = Math.max(1, this.view.height - top - bottom);
    return clamp(Math.round(top + this.settings.anchor * (free - 1)), 0, this.view.height - 1);
  }

  /** The goal, held inside the ground that may be shown. */
  private limited(goal: GroundPoint): GroundPoint {
    const { softness, last } = this.settings;
    const line = this.line.value;
    const { left, right } = this.insets;
    const scale = this.view.scaleAt(line);
    const toLeft = (this.view.width / 2 - left) / scale;
    const toRight = (this.view.width / 2 - right) / scale;
    const behind = this.view.aheadOf(line);
    const beyond = this.view.ahead[Math.max(0, this.insets.top)]! - behind;
    return {
      u: softClamp(goal.u, this.bounds.minU + toLeft, this.bounds.maxU - toRight, softness),
      // Under the touch controls more may show: only the free part has to end at the near limit.
      w: softClamp(goal.w, this.nearLimit(behind), last ?? this.bounds.maxW - beyond, softness),
    };
  }

  private place(): GroundCamera {
    const behind = this.view.aheadOf(this.line.value);
    this.current = this.view.snap({ u: this.u.value, w: this.w.value - behind });
    return this.current;
  }
}
