/**
 * The crowd: rows of small monsters that sway, and throw their arms up when something happens.
 * They have fixed seats in the stadium and stand in the shade behind the fence or the glass.
 */
import { randomSource } from './groundBrush';
import { FAN_KINDS, type PropArt, type PropBox } from './props';
import type { GroundView } from './groundView';
import type { Backdrop } from './stage';

export interface Seat {
  readonly u: number;
  readonly w: number;
  /** Height of the step it stands on, in ground units. */
  readonly lift: number;
  /** Rows further back lie deeper in the dark: 0 is the front row. */
  readonly row: number;
  /** Its number in the row, where a look asks for room between them. */
  readonly place?: number;
}

interface Fan extends Seat {
  readonly calm: PropArt;
  readonly cheer: PropArt;
  readonly flip: boolean;
  /** 0 to 1: when it moves, and how easily it cheers. */
  readonly mood: number;
  /** Pixels between two neighbours from which on there is room for this one. */
  readonly needs: number;
}

/**
 * Of a row of fans every eighth is always there, and the more room there is between neighbours, the
 * more of them join: first those in the middle between two others, then those between these.
 */
const NEEDS = [0, 1, 0.5, 1, 0.25, 1, 0.5, 1];

/** How a crowd is shown. */
export interface CrowdLook {
  /** From one to the next in a row, in ground units, and the pixels it takes to tell them apart. */
  readonly apart?: { readonly units: number; readonly pixels: number };
  /** Light on the rows from the front to the back; the last number counts for all behind it. */
  readonly bands: readonly number[];
  /** Sizes larger than their distance asks for, where a crowd is far away and still has faces. */
  readonly larger: number;
}
/** How far below its place a fan is that has just come, in ground units. */
const SUNK = 2.4;
const IN_THE_SHADE: CrowdLook = { bands: [2, 1, 1, 0], larger: 0 };

export class Crowd {
  /** 0 is a quiet moment, 1 a touchdown. Falls back by itself. */
  excitement = 0;
  private readonly fans: readonly Fan[];
  private readonly look: CrowdLook;

  constructor(art: PropBox, seats: readonly Seat[], seed = 13, look = IN_THE_SHADE) {
    this.look = look;
    const random = randomSource(seed);
    this.fans = [...seats]
      .sort((a, b) => b.w - a.w || Math.abs(b.u) - Math.abs(a.u))
      .map((seat) => {
        const kind = Math.floor(random() * FAN_KINDS);
        return {
          ...seat,
          calm: art.get(`fan${kind}-calm`),
          cheer: art.get(`fan${kind}-cheer`),
          flip: random() < 0.5,
          mood: random(),
          needs: NEEDS[(seat.place ?? 0) % NEEDS.length]!,
        };
      });
  }

  /** Whether a fan has room to be seen, 0 to 1. Between the two it is about to stand up. */
  private presence({ needs }: Fan, view: GroundView, line: number): number {
    const { apart } = this.look;
    if (!apart || needs === 0) return 1;
    const room = (view.depthScaleAt(line) * apart.units) / apart.pixels;
    return Math.min(1, (room / needs - 1) / 0.35);
  }

  private bandOf(row: number): number {
    const { bands } = this.look;
    return bands[Math.min(row, bands.length - 1)]!;
  }

  /** Something happened; `amount` is how big it was. */
  roar(amount: number): void {
    this.excitement = Math.min(1, Math.max(this.excitement, amount));
  }

  calmDown(dt: number): void {
    this.excitement = Math.max(0, this.excitement - dt * 0.28);
  }

  draw({ picture, view, camera, time, sizeAt }: Backdrop): void {
    const near = camera.w + view.aheadOf(view.height + 60);
    const far = camera.w + view.ahead[view.top]! + 6;
    for (const fan of this.fans) {
      if (fan.w > far) continue;
      if (fan.w < near) break;
      const foot = view.project(fan.u, fan.w, camera);
      if (foot.x < -24 || foot.x > view.width + 24) continue;
      const there = this.presence(fan, view, foot.y);
      if (there <= 0) continue;
      const beat = (time * (1.1 + fan.mood * 0.9) + fan.mood * 7) % 1;
      const up = fan.mood < 0.08 + this.excitement * 0.95 && beat < 0.35 + this.excitement * 0.4;
      const hop = up || beat > 0.86 ? 1 : 0;
      const art = up ? fan.cheer : fan.calm;
      const sunk = Math.round((1 - there) * SUNK * foot.scale);
      const y = foot.y - Math.round(fan.lift * foot.scale) - hop + sunk;
      const band = this.bandOf(fan.row);
      const size = Math.max(0, sizeAt(foot.y) - this.look.larger);
      picture.sprite(art.sizes[size]!, foot.x, y, art.kit.bands[band]!, fan.flip);
    }
  }
}
