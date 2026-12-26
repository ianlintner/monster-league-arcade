/**
 * Pure input model for the hockey scene: the keyboard codes the rink owns,
 * the held state applied on keydown/keyup, the move vector, and clearing on
 * blur. Kept away from Phaser so tests can drive it directly.
 */
import type { Vec } from '../sim/types';

/** Logical key codes the rink owns. Every other key passes through to the page. */
export const RINK_KEYS: ReadonlySet<string> = new Set([
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyS',
  'KeyE',
  'KeyQ',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** One tick's worth of the human's commands, drained by the scene each tick. */
export interface HumanInputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  /** Keys physically held right now (drives turbo and re-derives the arrows). */
  keys: Set<string>;
  /** Held pointer steering target in screen pixels, or null when nothing is held. */
  steer: Vec | null;
  pass: boolean;
  shoot: boolean;
  check: boolean;
  turbo: boolean;
  /** -1 / +1 to cycle skaters, applied once. */
  cycle: number;
}

export function emptyHumanInput(): HumanInputState {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    keys: new Set<string>(),
    steer: null,
    pass: false,
    shoot: false,
    check: false,
    turbo: false,
    cycle: 0,
  };
}

/**
 * Apply one keydown/keyup to the input state. Returns true when the rink owns
 * the key (so the caller can preventDefault). Edges (shoot/pass/check/cycle)
 * latch on keydown only; movement and turbo follow what is physically held.
 */
export function applyHumanKey(st: HumanInputState, code: string, down: boolean): boolean {
  if (!RINK_KEYS.has(code)) return false;
  if (down) st.keys.add(code);
  else st.keys.delete(code);
  const has = (c: string): boolean => st.keys.has(c);
  st.left = has('ArrowLeft') || has('KeyA');
  st.right = has('ArrowRight') || has('KeyD');
  st.up = has('ArrowUp') || has('KeyW');
  st.down = has('ArrowDown') || has('KeyS');
  if (has('ShiftLeft') || has('ShiftRight')) st.turbo = true;
  else if (!down && (code === 'ShiftLeft' || code === 'ShiftRight')) st.turbo = false;
  if (down) {
    if (code === 'Space') st.shoot = true;
    else if (code === 'KeyE') st.pass = true;
    else if (code === 'ShiftLeft' || code === 'ShiftRight') st.check = true;
    else if (code === 'Tab') st.cycle += 1;
    else if (code === 'KeyQ') st.cycle -= 1;
  }
  return true;
}

/**
 * Move vector for one tick: keyboard wins when held (no deadzone, the pad is a
 * promise to skate), otherwise a held pointer steers toward the target until
 * it is within a few pixels of the skater. A released pointer never steers.
 */
export function moveVector(st: HumanInputState, skaterScreen: Vec): Vec {
  let x = (st.right ? 1 : 0) - (st.left ? 1 : 0);
  let y = (st.down ? 1 : 0) - (st.up ? 1 : 0);
  if (x === 0 && y === 0 && st.steer) {
    const dx = st.steer.x - skaterScreen.x;
    const dy = st.steer.y - skaterScreen.y;
    const mag = Math.hypot(dx, dy);
    if (mag > 8) {
      x = dx / mag;
      y = dy / mag;
    }
  }
  const mag = Math.hypot(x, y);
  return mag > 1 ? { x: x / mag, y: y / mag } : { x, y };
}

/** Clear every held input (blur, visibility loss, or the end of a test). */
export function clearHeld(st: HumanInputState): void {
  st.up = false;
  st.down = false;
  st.left = false;
  st.right = false;
  st.keys.clear();
  st.steer = null;
  st.turbo = false;
  st.pass = false;
  st.shoot = false;
  st.check = false;
  st.cycle = 0;
}
