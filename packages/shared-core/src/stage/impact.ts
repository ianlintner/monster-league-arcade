/**
 * What a big hit does to the picture: everything stands still for a few hundredths of a second,
 * then the picture shakes by whole pixels and settles. Both are off for players who ask their
 * device for reduced motion.
 */

/** How long the picture holds and how far it shakes, for a tackle, a big hit, a casualty. */
const HITS = {
  tackle: { hold: 0.05, reach: 2, time: 0.2 },
  crunch: { hold: 0.08, reach: 3, time: 0.28 },
  casualty: { hold: 0.12, reach: 5, time: 0.4 },
} as const;

export type HitSize = keyof typeof HITS;

/** Directions of the shake, one per step, so it never drifts to one side. */
const SWINGS = [
  [1, 0],
  [-1, 1],
  [0, -1],
  [-1, 0],
  [1, 1],
  [0, -1],
] as const;
/** The shake moves on this many times a second, whatever the screen's refresh rate. */
const STEPS_PER_SECOND = 30;

export class Impact {
  /** Set from the player's device setting; takes effect at once. */
  reducedMotion = false;
  private hold = 0;
  private reach = 0;
  private time = 0;
  private left = 0;

  hit(size: HitSize): void {
    if (this.reducedMotion) return;
    const hit = HITS[size];
    if (hit.reach < this.reach * (this.left / (this.time || 1))) return;
    this.hold = Math.max(this.hold, hit.hold);
    this.reach = hit.reach;
    this.time = hit.time;
    this.left = hit.time;
  }

  /** The time that passes on the field while `dt` seconds pass for the player: 0 during a hold. */
  pass(dt: number): number {
    if (this.reducedMotion) {
      this.hold = 0;
      this.left = 0;
      return dt;
    }
    const held = Math.min(this.hold, dt);
    this.hold -= held;
    this.left = Math.max(0, this.left - (dt - held));
    return dt - held;
  }

  /** How far the picture is pushed right now, in whole pixels. */
  get offset(): { x: number; y: number } {
    if (this.left <= 0 || this.reducedMotion) return { x: 0, y: 0 };
    const reach = Math.ceil(this.reach * (this.left / this.time) ** 2);
    const step = Math.floor((this.time - this.left) * STEPS_PER_SECOND);
    const [x, y] = SWINGS[step % SWINGS.length]!;
    return { x: x * reach, y: y * Math.ceil(reach / 2) };
  }
}
