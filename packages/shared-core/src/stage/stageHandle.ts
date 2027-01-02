/** What tests and measurements read from a running stage, as `window.__stage`. */
import type { Mover } from './mover';
import type { Picture } from './picture';
import type { PixelGrid } from './pixelGrid';
import type { Stage } from './stage';
import type { StageScreen } from './stageScreen';

export interface StageHandle {
  readonly grid: PixelGrid;
  /** The picture itself, one number per game pixel. */
  readonly picture: Picture;
  readonly camera: { u: number; w: number };
  readonly time: number;
  /** Script time of the last frames, in milliseconds. */
  readonly frameTimes: readonly number[];
  readonly particles: number;
  readonly players: readonly { id: string; u: number; w: number; facing: number; move: string }[];
  /** Fill the air up to `amount` particles, to measure a busy frame. Returns how many there are. */
  flurry(amount: number): number;
}

/** The show of a sport, as far as tests look at it. */
export interface Show {
  readonly stage: Stage;
  readonly cast: readonly (Mover & { readonly id: string })[];
  flurry(amount: number): number;
}

/** Script time of the last ten seconds of frames. */
export class FrameClock {
  readonly times: number[] = [];
  private from = 0;

  start(): void {
    this.from = performance.now();
  }

  /** How long the frame has taken so far. */
  get spent(): number {
    return performance.now() - this.from;
  }

  stop(): void {
    this.times.push(this.spent);
    if (this.times.length > 600) this.times.shift();
  }
}

/** Put the handle on the window. `extra` adds what a sport wants to show. */
export function exposeStage(
  show: Show,
  screen: StageScreen,
  clock: FrameClock,
  extra: object = {},
): void {
  const handle: StageHandle = {
    get grid() {
      return screen.grid;
    },
    get picture() {
      return screen.picture;
    },
    get camera() {
      return show.stage.camera;
    },
    get time() {
      return show.stage.time;
    },
    frameTimes: clock.times,
    get particles() {
      return show.stage.particles.count;
    },
    get players() {
      return show.cast.map(({ id, u, w, facing, move }) => ({ id, u, w, facing, move }));
    },
    flurry: (amount) => show.flurry(amount),
  };
  Object.defineProperties(handle, Object.getOwnPropertyDescriptors(extra));
  (window as unknown as { __stage?: StageHandle }).__stage = handle;
}
