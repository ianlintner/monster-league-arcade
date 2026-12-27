/**
 * Pure input model for the hockey scene: the keyboard codes the rink owns,
 * the held state applied on keydown/keyup, the move vector, and clearing on
 * blur. Kept away from Phaser so tests can drive it directly.
 *
 * Key ownership is scoped, not global: gameplay keys apply only while the rink
 * itself owns focus (the canvas slot has tabindex="0"), and events whose target
 * is an interactive control are never captured. Tab is NOT a rink key — the page
 * chrome (hub link, CRT, mute, touch pads) stays reachable by keyboard, and
 * Q / E cycle skaters instead.
 */
import { KEY_MAPS } from '@monster-league/shared-core';
import type { Vec } from '../sim/types';

/** The keys one player uses. `check` doubles as turbo while it is held. */
export interface KeyLayout {
  readonly up: readonly string[];
  readonly down: readonly string[];
  readonly left: readonly string[];
  readonly right: readonly string[];
  readonly shoot: readonly string[];
  readonly pass: readonly string[];
  readonly check: readonly string[];
  readonly switch: readonly string[];
}

const [P1, P2] = [KEY_MAPS[0], KEY_MAPS[1]];

/** One player: WASD or arrows, with the arcade J / K / L buttons next to Space / E / Shift. */
export const SOLO_LAYOUT: KeyLayout = {
  up: [...P1.up, ...P2.up],
  down: [...P1.down, ...P2.down],
  left: [...P1.left, ...P2.left],
  right: [...P1.right, ...P2.right],
  shoot: P1.A,
  pass: ['KeyE', ...P1.B],
  check: ['ShiftLeft', 'ShiftRight', ...P1.C],
  switch: ['KeyQ'],
};

/** Two players share the keyboard: the shared arcade maps for P1 and P2, no key in both. */
export const DUO_LAYOUTS: readonly [KeyLayout, KeyLayout] = [
  {
    up: P1.up,
    down: P1.down,
    left: P1.left,
    right: P1.right,
    shoot: P1.A,
    pass: ['KeyE', ...P1.B],
    check: ['ShiftLeft', ...P1.C],
    switch: ['KeyQ'],
  },
  {
    up: P2.up,
    down: P2.down,
    left: P2.left,
    right: P2.right,
    shoot: P2.A,
    pass: P2.B,
    check: ['ShiftRight', ...P2.C],
    switch: ['KeyV'],
  },
];

/** Every key code a layout uses. */
export function layoutKeys(layout: KeyLayout): ReadonlySet<string> {
  return new Set(Object.values(layout).flat());
}

/** Logical key codes the rink owns while it has focus. Every other key passes through. */
export const RINK_KEYS: ReadonlySet<string> = layoutKeys(SOLO_LAYOUT);

/** Controls with their own native keyboard behaviour (Enter/Space click, typing). */
const INTERACTIVE_SELECTOR =
  'input, textarea, select, button, a[href], summary, [role="button"], [role="link"], [contenteditable=""], [contenteditable="true"]';

/** True when a key event originated in a control that handles its own keys. */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  const el = target as (HTMLElement & { closest?: (s: string) => Element | null }) | null;
  if (!el || typeof el.closest !== 'function') return false;
  return el.isContentEditable === true || el.closest(INTERACTIVE_SELECTOR) !== null;
}

/**
 * The single decision used by the scene for both keydown and keyup: should the
 * rink treat this event as a gameplay key? The rink must own focus
 * (`rinkFocused`) and the event must not come from an interactive control (so
 * Space/Enter on a focused button still click it and never queue a shot).
 */
export function ownsRinkKey(
  code: string,
  rinkFocused: boolean,
  target: EventTarget | null,
  keys: ReadonlySet<string> = RINK_KEYS,
): boolean {
  return rinkFocused && !isInteractiveTarget(target) && keys.has(code);
}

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
  /** Held gamepad stick / d-pad vector for this poll, or null when centred. */
  pad: Vec | null;
  /** Held gamepad C button (turbo), kept apart from the keyboard's Shift flag. */
  padTurbo: boolean;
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
    pad: null,
    padTurbo: false,
    pass: false,
    shoot: false,
    check: false,
    turbo: false,
    cycle: 0,
  };
}

/**
 * Apply one keydown/keyup to the input state. Returns true when the key is a
 * rink key (so the caller can preventDefault). Edges (shoot/pass/check/cycle)
 * latch on keydown only; movement and turbo follow what is physically held.
 * This does not decide focus: callers gate on `ownsRinkKey` first.
 */
export function applyHumanKey(
  st: HumanInputState,
  code: string,
  down: boolean,
  layout: KeyLayout = SOLO_LAYOUT,
): boolean {
  const is = (codes: readonly string[]): boolean => codes.includes(code);
  if (!Object.values(layout).some(is)) return false;
  if (down) st.keys.add(code);
  else st.keys.delete(code);
  const held = (codes: readonly string[]): boolean => codes.some((c) => st.keys.has(c));
  st.left = held(layout.left);
  st.right = held(layout.right);
  st.up = held(layout.up);
  st.down = held(layout.down);
  if (held(layout.check)) st.turbo = true;
  else if (!down && is(layout.check)) st.turbo = false;
  if (down) {
    if (is(layout.shoot)) st.shoot = true;
    else if (is(layout.pass)) st.pass = true;
    else if (is(layout.check)) st.check = true;
    else if (is(layout.switch)) st.cycle -= 1;
  }
  return true;
}

/**
 * Move vector for one tick: keyboard wins when held (no deadzone, the pad is a
 * promise to skate), then a held gamepad stick/d-pad vector, otherwise a held
 * pointer steers toward the target until it is within a few pixels of the
 * skater. A released pointer never steers.
 */
export function moveVector(st: HumanInputState, skaterScreen: Vec): Vec {
  let x = (st.right ? 1 : 0) - (st.left ? 1 : 0);
  let y = (st.down ? 1 : 0) - (st.up ? 1 : 0);
  if (x === 0 && y === 0 && st.pad) {
    x = st.pad.x;
    y = st.pad.y;
  }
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
  st.pad = null;
  st.padTurbo = false;
  st.turbo = false;
  st.pass = false;
  st.shoot = false;
  st.check = false;
  st.cycle = 0;
}
