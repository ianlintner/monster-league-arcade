/**
 * The crowd: rows of small monsters that sway, and throw their arms up when something happens.
 * They have fixed seats in the stadium and stand in the shade behind the fence or the glass.
 */
import { randomSource } from './groundBrush';
import type { PropArt, PropBox } from './props';
import type { Backdrop } from './stage';

export interface Seat {
  readonly u: number;
  readonly w: number;
  /** Height of the step it stands on, in ground units. */
  readonly lift: number;
  /** Rows further back lie deeper in the dark: 0 is the front row. */
  readonly row: number;
}

interface Fan extends Seat {
  readonly calm: PropArt;
  readonly cheer: PropArt;
  readonly flip: boolean;
  /** 0 to 1: when it moves, and how easily it cheers. */
  readonly mood: number;
}

/** How many different monsters the props hold. */
const KINDS = 12;

export class Crowd {
  /** 0 is a quiet moment, 1 a touchdown. Falls back by itself. */
  excitement = 0;
  private readonly fans: readonly Fan[];

  constructor(art: PropBox, seats: readonly Seat[], seed = 13) {
    const random = randomSource(seed);
    this.fans = [...seats]
      .sort((a, b) => b.w - a.w || Math.abs(b.u) - Math.abs(a.u))
      .map((seat) => {
        const kind = Math.floor(random() * KINDS);
        return {
          ...seat,
          calm: art.get(`fan${kind}-calm`)!,
          cheer: art.get(`fan${kind}-cheer`)!,
          flip: random() < 0.5,
          mood: random(),
        };
      });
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
    const far = camera.w + view.ahead[0]! + 6;
    for (const fan of this.fans) {
      if (fan.w > far) continue;
      if (fan.w < near) break;
      const foot = view.project(fan.u, fan.w, camera);
      if (foot.x < -24 || foot.x > view.width + 24) continue;
      const beat = (time * (1.1 + fan.mood * 0.9) + fan.mood * 7) % 1;
      const up = fan.mood < 0.08 + this.excitement * 0.95 && beat < 0.35 + this.excitement * 0.4;
      const hop = up || beat > 0.86 ? 1 : 0;
      const art = up ? fan.cheer : fan.calm;
      const y = foot.y - Math.round(fan.lift * foot.scale) - hop;
      const band = fan.row === 0 ? 2 : fan.row < 3 ? 1 : 0;
      picture.sprite(art.sizes[sizeAt(foot.y)]!, foot.x, y, art.kit.bands[band]!, fan.flip);
    }
  }
}
