/**
 * A finger, or the mouse, held on the ice: the skater goes where it points, as How to Play says.
 * A press between or beside the touch controls is a thumb that missed its button and steers nobody.
 */
import type {
  GroundPoint,
  Patch,
  PictureInsets,
  StageScreen,
} from '@monster-league/shared-core/stage';
import type { Vec } from '../sim/types';

/** A finger this close to the skater, in feet, means: stay here. */
const HERE = 3;
/** Pixels around the touch controls that still belong to them. */
const NEARLY = 8;

export class Finger {
  /** The pixel of the picture under it, while it is held down. */
  at: Vec | null = null;
  private pointer: number | null = null;
  private readonly screen: StageScreen;
  private readonly insets: () => PictureInsets;

  /** The listeners go with the canvas of the screen. */
  constructor(screen: StageScreen, insets: () => PictureInsets) {
    this.screen = screen;
    this.insets = insets;
    const { canvas } = screen;
    canvas.addEventListener('pointerdown', (event) => {
      const at = screen.pixelAt(event);
      if (this.pointer !== null || !this.onIce(at)) return;
      this.pointer = event.pointerId;
      this.at = at;
      canvas.setPointerCapture?.(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pointer) this.at = screen.pixelAt(event);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(end, (event) => {
        if (event.pointerId !== this.pointer) return;
        this.pointer = null;
        this.at = null;
      });
    }
  }

  private onIce({ x, y }: Vec): boolean {
    const { width, height } = this.screen.picture;
    const { bottom, lowerLeft, lowerRight } = this.insets();
    const beside = (gap: number, thumb: Patch | undefined): boolean =>
      thumb !== undefined && gap < thumb.width + NEARLY && y >= height - thumb.height - NEARLY;
    return y < height - bottom && !beside(x, lowerLeft) && !beside(width - 1 - x, lowerRight);
  }
}

/** How to hold the stick to skate from one spot of the ice to another; up the screen is -1. */
export function stickTo(goal: GroundPoint, from: GroundPoint): Vec | null {
  const [right, up] = [goal.u - from.u, goal.w - from.w];
  const far = Math.hypot(right, up);
  return far > HERE ? { x: right / far, y: -up / far } : null;
}
