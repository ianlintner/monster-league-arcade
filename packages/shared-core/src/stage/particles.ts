/**
 * Embers, snow, breath, torn turf and ice chips: one or two pixels each, on the same grid as
 * everything else. They live in ground units, so they stay in the stadium when the camera moves.
 */
import { randomSource } from './groundBrush';
import type { GroundCamera, GroundView } from './groundView';
import type { Picture } from './picture';

export interface ParticleKind {
  /** Colours over its life, first to last, as picture colours. */
  readonly colours: readonly number[];
  /** Shortest and longest life in seconds. */
  readonly life: readonly [number, number];
  /** Pull in units per second squared; negative rises. */
  readonly fall: number;
  /** Share of its speed that is left after one second. */
  readonly drag: number;
  /** Sideways wander in units per second. */
  readonly sway: number;
  /** Pixels wide and tall while the first half of its life lasts. */
  readonly size: 1 | 2;
  /** Stays where it lands instead of vanishing. */
  readonly lies: boolean;
  /** Dark lower right edge while it is big, for bright bits over bright ground. */
  readonly shade?: number;
}

export interface Launch {
  readonly u: number;
  readonly w: number;
  /** Height above the ground. */
  readonly z?: number;
  readonly vu?: number;
  readonly vw?: number;
  readonly vz?: number;
  /** Random extra speed in every direction. */
  readonly spread?: number;
}

const CAPACITY = 512;

export class Particles {
  private readonly random = randomSource(66);
  private readonly kinds: (ParticleKind | null)[] = new Array<null>(CAPACITY).fill(null);
  private readonly u = new Float32Array(CAPACITY);
  private readonly w = new Float32Array(CAPACITY);
  private readonly z = new Float32Array(CAPACITY);
  private readonly vu = new Float32Array(CAPACITY);
  private readonly vw = new Float32Array(CAPACITY);
  private readonly vz = new Float32Array(CAPACITY);
  private readonly age = new Float32Array(CAPACITY);
  private readonly life = new Float32Array(CAPACITY);
  private next = 0;

  get count(): number {
    return this.kinds.reduce((n, kind) => n + (kind ? 1 : 0), 0);
  }

  /** Launch `amount` particles. When all places are taken the oldest ones give way. */
  add(kind: ParticleKind, amount: number, from: Launch): void {
    const { random } = this;
    const spread = from.spread ?? 0;
    const jitter = (): number => (random() * 2 - 1) * spread;
    for (let n = 0; n < amount; n++) {
      const i = this.next;
      this.next = (this.next + 1) % CAPACITY;
      this.kinds[i] = kind;
      this.u[i] = from.u + jitter() * 0.1;
      this.w[i] = from.w + jitter() * 0.1;
      this.z[i] = from.z ?? 0;
      this.vu[i] = (from.vu ?? 0) + jitter();
      this.vw[i] = (from.vw ?? 0) + jitter();
      this.vz[i] = (from.vz ?? 0) + (jitter() + spread) / 2;
      this.age[i] = 0;
      this.life[i] = kind.life[0] + random() * (kind.life[1] - kind.life[0]);
    }
  }

  clear(): void {
    this.kinds.fill(null);
  }

  update(dt: number): void {
    for (let i = 0; i < CAPACITY; i++) {
      const kind = this.kinds[i];
      if (!kind) continue;
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        this.kinds[i] = null;
        continue;
      }
      if (kind.lies && this.z[i]! <= 0 && this.vz[i]! <= 0) continue;
      const keep = kind.drag ** dt;
      this.vz[i] = (this.vz[i]! - kind.fall * dt) * keep;
      this.vu[i]! *= keep;
      this.vw[i]! *= keep;
      const sway = kind.sway * Math.sin(this.age[i]! * 3 + i);
      this.u[i]! += (this.vu[i]! + sway) * dt;
      this.w[i]! += this.vw[i]! * dt;
      this.z[i]! += this.vz[i]! * dt;
      if (this.z[i]! > 0 || kind.fall <= 0) continue;
      this.z[i] = 0;
      if (!kind.lies) this.kinds[i] = null;
    }
  }

  draw(picture: Picture, view: GroundView, camera: GroundCamera): void {
    for (let i = 0; i < CAPACITY; i++) {
      const kind = this.kinds[i];
      if (!kind) continue;
      const row = view.rowOf(this.w[i]! - camera.w);
      if (row < -40 || row > view.height + 80) continue;
      const scale = view.scaleAt(row);
      const x = Math.floor(view.width / 2 + (this.u[i]! - camera.u) * scale);
      const y = Math.round(row - this.z[i]! * scale);
      const share = this.age[i]! / this.life[i]!;
      const colour = kind.colours[Math.floor(share * kind.colours.length)]!;
      if (kind.size === 2 && share < 0.5) {
        if (kind.shade !== undefined) picture.box(x + 1, y, 2, 2, kind.shade);
        picture.box(x, y - 1, 2, 2, colour);
      } else picture.dot(x, y, colour);
    }
  }
}
