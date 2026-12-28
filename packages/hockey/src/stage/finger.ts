/**
 * The mouse held on the ice: the skater goes where it points, as How to Play says. For thumbs there
 * is the stick, whose pane lies over the picture, so a finger never gets here while they play.
 */
import type { GroundPoint, StageScreen } from '@monster-league/shared-core/stage';
import type { Vec } from '../sim/types';

/** A finger this close to the skater, in feet, means: stay here. */
const HERE = 3;

export class Finger {
  /** The pixel of the picture under it, while it is held down. */
  at: Vec | null = null;
  private pointer: number | null = null;

  /** The listeners go with the canvas of the screen. */
  constructor(screen: StageScreen) {
    const { canvas } = screen;
    canvas.addEventListener('pointerdown', (event) => {
      if (this.pointer !== null) return;
      this.pointer = event.pointerId;
      this.at = screen.pixelAt(event);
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
}

/** How to hold the stick to skate from one spot of the ice to another; up the screen is -1. */
export function stickTo(goal: GroundPoint, from: GroundPoint): Vec | null {
  const [right, up] = [goal.u - from.u, goal.w - from.w];
  const far = Math.hypot(right, up);
  return far > HERE ? { x: right / far, y: -up / far } : null;
}
