/**
 * Unified Genesis 3-button arcade input: A, B, C, Start + 8-way/360° direction.
 * Sources: keyboard (P1 WASD/JKL, P2 Arrows/Z-X-C), Gamepad API, on-screen touch.
 */
export type ArcadeButton = 'A' | 'B' | 'C' | 'START';
export type PlayerIndex = 0 | 1;

export interface InputSnapshot {
  /** Normalised direction vector, magnitude 0..1 (360° analog, 8-way digital). */
  x: number;
  y: number;
  buttons: Record<ArcadeButton, boolean>;
  /**
   * Edge-buffered presses: true for a button whose keydown arrived since the last
   * `poll()`, even if it was released again before this poll (a fast tap between
   * two frames is still delivered exactly once). Consumed by the next poll.
   */
  pressed: Record<ArcadeButton, boolean>;
}

export interface KeyMap {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  A: string[];
  B: string[];
  C: string[];
  START: string[];
}

export const KEY_MAPS: Record<PlayerIndex, KeyMap> = {
  0: {
    up: ['KeyW'],
    down: ['KeyS'],
    left: ['KeyA'],
    right: ['KeyD'],
    A: ['KeyJ', 'Space'],
    B: ['KeyK'],
    C: ['KeyL'],
    START: ['KeyP'],
  },
  1: {
    up: ['ArrowUp'],
    down: ['ArrowDown'],
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    A: ['KeyZ'],
    B: ['KeyX'],
    C: ['KeyC'],
    START: ['Enter'],
  },
};

/** Standard-mapping gamepad: South=A, East=B, West=C, Start=9. */
export const GAMEPAD_BUTTONS: Record<ArcadeButton, number> = { A: 0, B: 1, C: 2, START: 9 };
const STICK_DEADZONE = 0.25;

const BUTTONS: ArcadeButton[] = ['A', 'B', 'C', 'START'];

export function emptySnapshot(): InputSnapshot {
  return {
    x: 0,
    y: 0,
    buttons: { A: false, B: false, C: false, START: false },
    pressed: { A: false, B: false, C: false, START: false },
  };
}

/** Normalise a raw vector: apply deadzone and clamp magnitude to 1. */
export function normalizeDirection(x: number, y: number, deadzone = STICK_DEADZONE) {
  const mag = Math.hypot(x, y);
  if (mag < deadzone) return { x: 0, y: 0 };
  const k = mag > 1 ? 1 / mag : 1;
  return { x: x * k, y: y * k };
}

/** Digital 8-way vector from four direction flags (diagonals normalised). */
export function digitalDirection(up: boolean, down: boolean, left: boolean, right: boolean) {
  const x = (right ? 1 : 0) - (left ? 1 : 0);
  const y = (down ? 1 : 0) - (up ? 1 : 0);
  const mag = Math.hypot(x, y);
  return mag === 0 ? { x: 0, y: 0 } : { x: x / mag, y: y / mag };
}

const ALL_MAPPED_CODES = new Set(Object.values(KEY_MAPS).flatMap((m) => Object.values(m).flat()));

const INTERACTIVE_SELECTOR =
  'input, textarea, select, button, a[href], summary, [role="button"], [role="link"], [contenteditable=""], [contenteditable="true"]';

/** True when the key event target is a control with native keyboard behaviour. */
export function isInteractiveOrEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return el.isContentEditable === true || el.closest(INTERACTIVE_SELECTOR) !== null;
}

export class InputManager {
  private keys = new Set<string>();
  private touch: Record<PlayerIndex, Set<string>> = { 0: new Set(), 1: new Set() };
  private target: Window | null = null;
  /**
   * Edge latches: a keydown (or touch/gamepad press) sets the latch; the next
   * `poll()` reads it into `snapshot.pressed` and clears it. This is what makes a
   * fast tap between two frames still register exactly once.
   */
  private pressedKeys = new Set<string>();
  private pressedTouch: Record<PlayerIndex, Set<string>> = { 0: new Set(), 1: new Set() };
  private prevPadButtons: Record<PlayerIndex, Set<ArcadeButton>> = {
    0: new Set(),
    1: new Set(),
  };
  /**
   * Gamepad press edges latched between polls. `poll()` runs at a fixed 60 Hz,
   * but a controller tap can start and finish inside that interval. Call
   * `sampleGamepads()` once per animation frame (in addition to `poll()`) so a
   * ~30 ms press is captured before it is released; `poll()` then consumes the
   * latch exactly once, just like keyboard/touch edges.
   */
  private latchedPadButtons: Record<PlayerIndex, Set<ArcadeButton>> = {
    0: new Set(),
    1: new Set(),
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);
    // Only latch a press edge when the key actually reaches the game: a key typed
    // into a form field must not queue a game edge (nor be preventDefault'd).
    if (isInteractiveOrEditableTarget(e.target)) return;
    // Ignore auto-repeat: only a fresh keydown (repeat === false) latches an edge,
    // otherwise holding a key would re-fire "pressed" at the OS repeat rate — the
    // old `JustDown` path did not.
    if (!e.repeat) this.pressedKeys.add(e.code);
    if (ALL_MAPPED_CODES.has(e.code)) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };
  private onBlur = (): void => {
    // A window losing focus must drop both the held-key level state and any
    // pending press-edge latches, otherwise a key pressed before blur (or a P2
    // code the scene never polls for) would leave a stale edge that re-fires on
    // the next relevant poll.
    this.keys.clear();
    this.pressedKeys.clear();
    this.pressedTouch[0].clear();
    this.pressedTouch[1].clear();
    this.latchedPadButtons[0].clear();
    this.latchedPadButtons[1].clear();
  };

  private padSampleHandle: number | null = null;
  private readonly padSampleLoop = (): void => {
    this.sampleGamepads();
    if (typeof requestAnimationFrame !== 'function') return;
    this.padSampleHandle = requestAnimationFrame(this.padSampleLoop);
  };

  attach(target: Window = window): void {
    this.detach();
    this.target = target;
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
    // Sample gamepads on every animation frame, independently of the scene's
    // fixed-rate input poll. A short tap can go down and up between two polls;
    // the per-frame sample catches its rising edge and the next poll consumes
    // it once. `detach()` cancels the loop with the key listeners.
    if (typeof requestAnimationFrame === 'function' && this.padSampleHandle === null) {
      this.padSampleHandle = requestAnimationFrame(this.padSampleLoop);
    }
  }

  detach(): void {
    if (this.target) {
      this.target.removeEventListener('keydown', this.onKeyDown);
      this.target.removeEventListener('keyup', this.onKeyUp);
      this.target.removeEventListener('blur', this.onBlur);
      this.target = null;
    }
    if (this.padSampleHandle !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.padSampleHandle);
    }
    this.padSampleHandle = null;
    this.keys.clear();
    this.pressedKeys.clear();
    this.pressedTouch[0].clear();
    this.pressedTouch[1].clear();
    this.latchedPadButtons[0].clear();
    this.latchedPadButtons[1].clear();
    this.prevPadButtons[0].clear();
    this.prevPadButtons[1].clear();
  }

  /** Drive from on-screen touch controls: names are 'up','down','left','right','A','B','C','START'. */
  setTouch(player: PlayerIndex, control: string, pressed: boolean): void {
    if (pressed) {
      this.touch[player].add(control);
      this.pressedTouch[player].add(control);
    } else {
      this.touch[player].delete(control);
    }
  }

  /** Inject a key state directly (tests / synthetic input). */
  setKey(code: string, pressed: boolean): void {
    if (pressed) {
      this.keys.add(code);
      this.pressedKeys.add(code);
    } else {
      this.keys.delete(code);
    }
  }

  private held(player: PlayerIndex, control: keyof KeyMap): boolean {
    return (
      KEY_MAPS[player][control].some((c) => this.keys.has(c)) || this.touch[player].has(control)
    );
  }

  private gamepadFor(player: PlayerIndex): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function')
      return null;
    const pads = navigator.getGamepads();
    return pads?.[player] ?? null;
  }

  /**
   * Observe gamepad buttons *without* consuming input edges. Call this once per
   * animation frame (before the fixed-rate `poll()`) so a press that starts and
   * ends between two polls still latches a rising edge. Safe to call as often as
   * needed: only false→true transitions latch, and a latch survives every
   * subsequent sample until a `poll()` consumes it.
   */
  sampleGamepads(): void {
    for (const player of [0, 1] as const) {
      const pad = this.gamepadFor(player);
      if (!pad) continue;
      const now = new Set<ArcadeButton>();
      for (const b of BUTTONS) {
        if (pad.buttons[GAMEPAD_BUTTONS[b]]?.pressed) now.add(b);
      }
      for (const b of now) {
        if (!this.prevPadButtons[player].has(b)) this.latchedPadButtons[player].add(b);
      }
      this.prevPadButtons[player] = now;
    }
  }

  poll(player: PlayerIndex): InputSnapshot {
    // Sample once here as well, so callers that only use `poll()` keep the
    // existing false→true edge detection. Frames that also call
    // `sampleGamepads()` earlier still latch the edge only once (the second
    // sample sees the same held level, not a new rising edge).
    this.sampleGamepads();
    const snap = emptySnapshot();
    const dir = digitalDirection(
      this.held(player, 'up'),
      this.held(player, 'down'),
      this.held(player, 'left'),
      this.held(player, 'right'),
    );
    let { x, y } = dir;
    for (const b of BUTTONS) snap.buttons[b] = this.held(player, b);

    // Edge-buffered presses: a button is "pressed" this poll if its key/touch
    // latch fired since the last poll, or its gamepad button transitioned
    // false→true since the last poll. Consume the latches now so each press is
    // delivered exactly once.
    for (const b of BUTTONS) {
      const keyPressed = KEY_MAPS[player][b].some((c) => this.pressedKeys.has(c));
      const touchPressed = this.pressedTouch[player].has(b);
      snap.pressed[b] = keyPressed || touchPressed;
    }
    for (const b of BUTTONS) {
      for (const c of KEY_MAPS[player][b]) this.pressedKeys.delete(c);
      this.pressedTouch[player].delete(b);
    }

    const pad = this.gamepadFor(player);
    if (pad) {
      const dx = (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0);
      const dy = (pad.buttons[13]?.pressed ? 1 : 0) - (pad.buttons[12]?.pressed ? 1 : 0);
      const stick = normalizeDirection(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      const padDir =
        dx !== 0 || dy !== 0 ? digitalDirection(dy < 0, dy > 0, dx < 0, dx > 0) : stick;
      if (padDir.x !== 0 || padDir.y !== 0) {
        x = padDir.x;
        y = padDir.y;
      }
      for (const b of BUTTONS) {
        if (pad.buttons[GAMEPAD_BUTTONS[b]]?.pressed) snap.buttons[b] = true;
      }
      // Latched false→true edges (from `sampleGamepads()` since the last poll)
      // are delivered now and consumed; a tap between polls is never dropped.
      for (const b of this.latchedPadButtons[player]) {
        snap.pressed[b] = true;
      }
      this.latchedPadButtons[player].clear();
    }
    snap.x = x;
    snap.y = y;
    return snap;
  }
}
