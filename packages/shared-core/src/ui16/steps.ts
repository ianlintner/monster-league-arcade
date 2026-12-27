/** Turns a held direction into single steps: one at once, then repeats while it stays pushed. */
import type { InputSnapshot } from '../input/InputManager';
import type { Direction } from './icons';

const FIRST = 0.36;
const NEXT = 0.13;
const PUSH = 0.5;

export class Steps {
  private held: Direction | null = null;
  private due = 0;

  /** The step for this frame, or null. `t` is a running clock in seconds. */
  next(snap: Pick<InputSnapshot, 'x' | 'y'>, t: number): Direction | null {
    const { x, y } = snap;
    let dir: Direction | null = null;
    if (Math.max(Math.abs(x), Math.abs(y)) >= PUSH) {
      if (Math.abs(x) >= Math.abs(y)) dir = x > 0 ? 'right' : 'left';
      else dir = y > 0 ? 'down' : 'up';
    }
    if (dir !== this.held) {
      this.held = dir;
      this.due = t + FIRST;
      return dir;
    }
    if (dir === null || t < this.due) return null;
    this.due = t + NEXT;
    return dir;
  }

  /** Forget what is held, for example when a new screen opens under a pushed stick. */
  hold(dir: Direction | null, t: number): void {
    this.held = dir;
    this.due = t + FIRST;
  }
}

/** The entry `by` places further in a list, running round at the ends. */
export function turn<T>(list: readonly T[], at: T, by: number): T {
  const i = list.indexOf(at);
  return list[(((i + by) % list.length) + list.length) % list.length]!;
}
