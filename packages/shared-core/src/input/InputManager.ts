/**
 * Unified Genesis 3-button arcade input: A, B, C, Start + 8-way/360° direction.
 * Sources: keyboard (P1 WASD/JKL, P2 Arrows/Z-X-C), Gamepad API, on-screen touch.
 * A game can bring its own keys and two controls of its own (see `ExtraButton`).
 */
export type ArcadeButton = 'A' | 'B' | 'C' | 'START';
/**
 * Controls beyond the arcade pad, for a game with keys or touch buttons for them. They follow
 * the same rules as the four buttons; a game that does not map them can ignore them.
 */
export type ExtraButton = 'SWITCH' | 'TURBO';
export type ButtonStates = Record<ArcadeButton, boolean> & Partial<Record<ExtraButton, boolean>>;
export type PlayerIndex = 0 | 1;

export interface InputSnapshot {
  /** Normalised direction vector, magnitude 0..1 (360° analog, 8-way digital). */
  x: number;
  y: number;
  buttons: ButtonStates;
  /**
   * Edge-buffered presses: true for a button whose keydown arrived since the last
   * `poll()`, even if it was released again before this poll (a fast tap between
   * two frames is still delivered exactly once). Consumed by the next poll.
   */
  pressed: ButtonStates;
  /**
   * When this was polled, and when each press in `pressed` was made, on `InputManager.moment`.
   * Whoever draws pictures can tell by them which one a press was made for, however late he hears
   * of it. A snapshot made by hand has none.
   */
  polled?: number;
  came?: Partial<Record<Button, number>>;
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
  SWITCH?: string[];
  TURBO?: string[];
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

/** Standard-mapping gamepad: South=A, East=B, West=C, North=SWITCH, Start=9. */
export const GAMEPAD_BUTTONS: Record<ArcadeButton, number> & Partial<Record<ExtraButton, number>> =
  { A: 0, B: 1, C: 2, START: 9, SWITCH: 3 };
const STICK_DEADZONE = 0.25;

type Button = ArcadeButton | ExtraButton;
const BUTTONS: Button[] = ['A', 'B', 'C', 'START', 'SWITCH', 'TURBO'];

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

const INTERACTIVE_SELECTOR =
  'input, textarea, select, button, a[href], summary, [role="button"], [role="link"], [contenteditable=""], [contenteditable="true"]';

/** True when the key event target is a control with native keyboard behaviour. */
export function isInteractiveOrEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return el.isContentEditable === true || el.closest(INTERACTIVE_SELECTOR) !== null;
}

function padButtonDown(pad: Gamepad, button: Button): boolean {
  const index = GAMEPAD_BUTTONS[button];
  return index !== undefined && pad.buttons[index]?.pressed === true;
}

export class InputManager {
  private keys = new Set<string>();
  private touch: Record<PlayerIndex, Set<string>> = { 0: new Set(), 1: new Set() };
  private touchStick: Record<PlayerIndex, { x: number; y: number } | null> = { 0: null, 1: null };
  private target: Window | null = null;
  private owns: ((e: KeyboardEvent) => boolean) | null = null;
  private readonly mappedCodes: ReadonlySet<string>;
  private count = 0;
  /**
   * Edge latches: a keydown (or touch/gamepad press) sets the latch, to the moment it
   * came; the next `poll()` reads it into `snapshot.pressed` and clears it. This is what
   * makes a fast tap between two frames still register exactly once.
   */
  private pressedKeys = new Map<string, number>();
  private pressedTouch: Record<PlayerIndex, Map<string, number>> = { 0: new Map(), 1: new Map() };
  // A modal can consume a hold as well as its press. Mask the pad source only:
  // a new keyboard/touch press of the same action is still valid.
  private overlayHolds: Record<PlayerIndex, Set<Button>> = { 0: new Set(), 1: new Set() };
  private prevPadButtons: Record<PlayerIndex, Set<Button>> = {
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
  private latchedPadButtons: Record<PlayerIndex, Map<Button, number>> = {
    0: new Map(),
    1: new Map(),
  };

  constructor(private readonly keyMaps: Record<PlayerIndex, KeyMap> = KEY_MAPS) {
    const codes = Object.values(keyMaps).flatMap((map) => Object.values(map) as string[][]);
    this.mappedCodes = new Set(codes.flat());
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // A press the page keeps for itself leaves no trace here.
    if (this.owns && !this.owns(e)) return;
    // An OS repeat after a modal swallowed the original press is not a new hold.
    if (!e.repeat) this.keys.add(e.code);
    // Only latch a press edge when the key actually reaches the game: a key typed
    // into a form field must not queue a game edge (nor be preventDefault'd).
    if (!this.owns && isInteractiveOrEditableTarget(e.target)) return;
    // Ignore auto-repeat: only a fresh keydown (repeat === false) latches an edge,
    // otherwise holding a key would re-fire "pressed" at the OS repeat rate — the
    // old `JustDown` path did not.
    if (!e.repeat) this.pressedKeys.set(e.code, ++this.count);
    if (this.mappedCodes.has(e.code)) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };
  private onBlur = (): void => {
    // A window losing focus must drop both the held-key level state and any
    // pending press-edge latches, otherwise a key pressed before blur (or a P2
    // code the scene never polls for) would leave a stale edge that re-fires on
    // the next relevant poll.
    this.release();
  };

  private padSampleHandle: number | null = null;
  private readonly padSampleLoop = (): void => {
    this.sampleGamepads();
    if (typeof requestAnimationFrame !== 'function') return;
    this.padSampleHandle = requestAnimationFrame(this.padSampleLoop);
  };

  /**
   * Listen for keys on `target`. A page with its own focus rules passes `owns` to decide which
   * presses are the game's; without it every key counts except one typed into a control. A
   * release is always taken, whatever has the focus by then, so no key can get stuck.
   */
  attach(target: Window = window, owns?: (e: KeyboardEvent) => boolean): void {
    this.detach();
    this.target = target;
    this.owns = owns ?? null;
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
    this.overlayHolds[0].clear();
    this.overlayHolds[1].clear();
  }

  /** Let go of every key, and forget key presses nobody has polled yet. Fingers and pads stay. */
  releaseKeys(): void {
    this.keys.clear();
    this.pressedKeys.clear();
  }

  /**
   * Let go of everything: keys, fingers, and presses nobody has polled yet. For when the game
   * stops listening for a moment (a menu opens, the page goes out of sight). A controller
   * button that is down right now counts as a press again only after it was let go.
   */
  release(): void {
    this.sampleGamepads();
    this.releaseKeys();
    for (const player of [0, 1] as const) {
      this.touch[player].clear();
      this.touchStick[player] = null;
      this.pressedTouch[player].clear();
      this.latchedPadButtons[player].clear();
    }
  }

  /** Discard both edges and holds consumed by a modal, until each button comes up. */
  releaseForOverlay(): void {
    this.release();
    for (const player of [0, 1] as const) {
      this.overlayHolds[player] = new Set(this.prevPadButtons[player]);
    }
  }

  /** Drive from on-screen touch controls: a direction ('up', 'down', 'left', 'right') or a button. */
  setTouch(player: PlayerIndex, control: string, pressed: boolean): void {
    if (pressed) {
      this.touch[player].add(control);
      this.pressedTouch[player].set(control, ++this.count);
    } else {
      this.touch[player].delete(control);
    }
  }

  /** A finger on the field instead of a d-pad: any direction, held until it is set to null. */
  setTouchStick(player: PlayerIndex, direction: { x: number; y: number } | null): void {
    this.touchStick[player] = direction;
  }

  /** Inject a key state directly (tests / synthetic input). */
  setKey(code: string, pressed: boolean): void {
    if (pressed) {
      this.keys.add(code);
      this.pressedKeys.set(code, ++this.count);
    } else {
      this.keys.delete(code);
    }
  }

  /**
   * A clock that only counts: it moves on with every press and every poll, so of two things one can
   * tell which came first. Looking at it takes nothing from anybody.
   */
  get moment(): number {
    return this.count;
  }

  /** The keys of one player, for prompts that name them. */
  keysOf(player: PlayerIndex): KeyMap {
    return this.keyMaps[player];
  }

  private codesFor(player: PlayerIndex, control: keyof KeyMap): readonly string[] {
    return this.keyMaps[player][control] ?? [];
  }

  private held(player: PlayerIndex, control: keyof KeyMap): boolean {
    return (
      this.codesFor(player, control).some((c) => this.keys.has(c)) ||
      this.touch[player].has(control)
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
      if (!pad) {
        this.prevPadButtons[player].clear();
        this.overlayHolds[player].clear();
        continue;
      }
      const now = new Set(BUTTONS.filter((b) => padButtonDown(pad, b)));
      for (const b of this.overlayHolds[player]) {
        if (!now.has(b)) this.overlayHolds[player].delete(b);
      }
      for (const b of now) {
        if (!this.prevPadButtons[player].has(b))
          this.latchedPadButtons[player].set(b, ++this.count);
      }
      this.prevPadButtons[player] = now;
    }
  }

  /** Where a player pushes at this moment, on a pad, with keys or a finger. Takes no press. */
  direction(player: PlayerIndex): { x: number; y: number } {
    const pad = this.gamepadFor(player);
    if (pad) {
      const dx = (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0);
      const dy = (pad.buttons[13]?.pressed ? 1 : 0) - (pad.buttons[12]?.pressed ? 1 : 0);
      const padDir =
        dx !== 0 || dy !== 0
          ? digitalDirection(dy < 0, dy > 0, dx < 0, dx > 0)
          : normalizeDirection(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      if (padDir.x !== 0 || padDir.y !== 0) return padDir;
    }
    const dir = digitalDirection(
      this.held(player, 'up'),
      this.held(player, 'down'),
      this.held(player, 'left'),
      this.held(player, 'right'),
    );
    const stick = this.touchStick[player];
    if (!stick || dir.x !== 0 || dir.y !== 0) return dir;
    return normalizeDirection(stick.x, stick.y, 0);
  }

  poll(player: PlayerIndex): InputSnapshot {
    // Sample once here as well, so callers that only use `poll()` keep the
    // existing false→true edge detection. Frames that also call
    // `sampleGamepads()` earlier still latch the edge only once (the second
    // sample sees the same held level, not a new rising edge).
    this.sampleGamepads();
    const snap = emptySnapshot();
    ({ x: snap.x, y: snap.y } = this.direction(player));
    const pad = this.gamepadFor(player);
    for (const b of BUTTONS)
      snap.buttons[b] =
        this.held(player, b) ||
        (pad !== null && !this.overlayHolds[player].has(b) && padButtonDown(pad, b));

    // Edge-buffered presses: a button is "pressed" this poll if its key/touch
    // latch fired since the last poll, or its gamepad button transitioned
    // false→true since the last poll. Of several presses the last one counts.
    const came: Partial<Record<Button, number>> = {};
    const take = (b: Button, moment: number | undefined): void => {
      if (moment !== undefined) came[b] = Math.max(came[b] ?? 0, moment);
    };
    for (const b of BUTTONS) {
      for (const c of this.codesFor(player, b)) take(b, this.pressedKeys.get(c));
      take(b, this.pressedTouch[player].get(b));
      if (pad) take(b, this.latchedPadButtons[player].get(b));
    }
    // Consume the latches now so each press is delivered exactly once.
    for (const b of BUTTONS) {
      snap.pressed[b] = came[b] !== undefined;
      for (const c of this.codesFor(player, b)) this.pressedKeys.delete(c);
      this.pressedTouch[player].delete(b);
    }
    if (pad) this.latchedPadButtons[player].clear();
    snap.came = came;
    snap.polled = ++this.count;
    return snap;
  }
}
