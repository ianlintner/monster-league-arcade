/** Turns a held direction into single steps: one at once, then repeats while it stays pushed. */
import type { InputSnapshot } from '../input/InputManager';
import type { Direction } from './icons';

const FIRST = 0.36;
const NEXT = 0.13;
const PUSH = 0.5;

/** The direction a stick or cross is pushed in, or null near the middle. */
export function heading({ x, y }: Pick<InputSnapshot, 'x' | 'y'>): Direction | null {
  if (Math.max(Math.abs(x), Math.abs(y)) < PUSH) return null;
  if (Math.abs(x) >= Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}

export class Steps {
  private held: Direction | null = null;
  private due = 0;

  /** The step for this frame, or null. `t` is a running clock in seconds. */
  next(snap: Pick<InputSnapshot, 'x' | 'y'>, t: number): Direction | null {
    const dir = heading(snap);
    if (dir !== this.held) {
      this.held = dir;
      this.due = t + FIRST;
      return dir;
    }
    if (dir === null || t < this.due) return null;
    this.due = t + NEXT;
    return dir;
  }

  /** Something new opens: a direction that is still pushed counts again only after it was let go. */
  rest(): void {
    this.due = Infinity;
  }
}

/** The entry `by` places further in a list, running round at the ends. */
export function turn<T>(list: readonly T[], at: T, by: number): T {
  const i = list.indexOf(at);
  return list[(((i + by) % list.length) + list.length) % list.length]!;
}
