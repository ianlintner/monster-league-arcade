/**
 * On-screen arcade controls — the DOM half of the existing shared `InputManager`.
 *
 * No new input model: every pad/face button calls `InputManager.setTouch` on the
 * same instance the match polls, so taps are indistinguishable from keyboard or
 * gamepad input and keep the manager's edge-buffered latch (a quick tap is
 * delivered exactly once). The overlay is a page-level concern, not a Phaser
 * scene concern; the page owns the manager and passes it to `bootFootball`.
 */
import type { InputManager, PlayerIndex } from './InputManager';

export type TouchControl = 'up' | 'down' | 'left' | 'right' | 'A' | 'B' | 'C' | 'START';

export interface TouchControlsOptions {
  /** The same manager the game polls (P1 by default). */
  input: InputManager;
  doc?: Document;
  win?: Window;
  player?: PlayerIndex;
  host?: HTMLElement;
  /** What the buttons do, for screen readers. The default is football. */
  labels?: Partial<Record<TouchControl, string>>;
}

/** Order matters: it is also the visual order in each cluster. */
const DPAD: TouchControl[] = ['up', 'left', 'right', 'down'];
const FACE: TouchControl[] = ['A', 'B', 'C', 'START'];

const LABELS: Record<TouchControl, string> = {
  up: 'Up — move north',
  down: 'Down — move south',
  left: 'Left — move west',
  right: 'Right — move east',
  A: 'A — call play, dive or throw',
  B: 'B — call play, switch defender or throw',
  C: 'C — call play, hike, turbo or throw',
  START: 'START — restart after the final whistle',
};

/** Compact contextual sub-labels on the face buttons (arcade shorthand). */
const HINTS: Record<TouchControl, string> = {
  up: '',
  down: '',
  left: '',
  right: '',
  A: 'ACT',
  B: 'SW',
  C: 'GO',
  START: '',
};

/** Shared slide state for one mounted overlay. */
interface SlideState {
  active: boolean;
  held: TouchControl[];
}

function makeButton(
  doc: Document,
  input: InputManager,
  player: PlayerIndex,
  control: TouchControl,
  slide: SlideState,
  label: string,
): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `gsn-touch-btn gsn-touch-btn--${control}`;
  button.dataset.control = control;
  button.setAttribute('data-testid', `touch-${control}`);
  button.setAttribute('aria-label', label);
  if (HINTS[control]) {
    button.setAttribute('data-hint', HINTS[control]);
    const caption = doc.createElement('span');
    caption.className = 'gsn-touch-btn__label';
    caption.textContent = control === 'START' ? 'START' : control.toUpperCase();
    const hint = doc.createElement('span');
    hint.className = 'gsn-touch-btn__hint';
    hint.textContent = HINTS[control];
    button.append(caption, hint);
  } else {
    button.textContent = control === 'START' ? 'START' : control.toUpperCase();
  }

  const press = (event: PointerEvent): void => {
    event.preventDefault();
    button.classList.add('is-pressed');
    // Pointer capture keeps the release on this button even if the finger drifts;
    // jsdom has no capture API, hence the guards.
    if (typeof button.setPointerCapture === 'function' && event.pointerId !== undefined) {
      button.setPointerCapture(event.pointerId);
    }
    input.setTouch(player, control, true);
  };
  const release = (event: PointerEvent): void => {
    // While the thumb slides within the D-pad, the cluster handler owns the
    // direction state; a button's pointerleave/pointerup must not drop the held
    // input mid-slide. `endSlide` is responsible for the final release, and
    // force-clears every direction (including the one latched by `press`).
    if (DPAD.includes(control) && slide.active) return;
    button.classList.remove('is-pressed');
    input.setTouch(player, control, false);
    if (
      typeof button.releasePointerCapture === 'function' &&
      event.pointerId !== undefined &&
      typeof button.hasPointerCapture === 'function' &&
      button.hasPointerCapture(event.pointerId)
    ) {
      button.releasePointerCapture(event.pointerId);
    }
  };

  button.addEventListener('pointerdown', press);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('pointerleave', release);
  button.addEventListener('lostpointercapture', release);
  return button;
}

/** On the body once the overlay is in use. The style sheet then makes room for it. */
const READY = 'gsn-touch-ready';
/** What it takes to undo each mounted overlay. */
const undo = new WeakMap<HTMLElement, () => void>();

/**
 * Build the pad + A/B/C/START overlay once and append it to `host` (body by
 * default). CSS shows it on coarse pointers and after the first real touch on a
 * hybrid device; desktop never sees it. A page that will mount it again can just
 * remove it; one that goes on without it calls `unmountTouchControls`.
 */
export function mountTouchControls(opts: TouchControlsOptions): HTMLElement {
  const { input, doc = document, win = window, player = 0 } = opts;
  const labels = { ...LABELS, ...opts.labels };
  const host = opts.host ?? doc.body;

  const root = doc.createElement('div');
  root.className = 'gsn-touch-controls';
  root.setAttribute('data-testid', 'touch-controls');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'On-screen game controls');

  const dpad = doc.createElement('div');
  dpad.className = 'gsn-touch-controls__dpad';
  const buttons = new Map<TouchControl, HTMLButtonElement>();
  const slide: SlideState = { active: false, held: [] };
  for (const control of DPAD) {
    const button = makeButton(doc, input, player, control, slide, labels[control]);
    buttons.set(control, button);
    dpad.append(button);
  }

  // A thumb sliding across the cross must transition between directions without
  // dropping input in the 4px visual gaps between the islands. Pointer capture
  // keeps pointermove targeted at the cluster, so hit-test the square ourselves.
  // Diagonals are expressed as two simultaneous direction holds.
  const setDirections = (next: TouchControl[]): void => {
    for (const direction of DPAD) {
      const wanted = next.includes(direction);
      const held = slide.held.includes(direction);
      if (wanted === held) continue;
      input.setTouch(player, direction, wanted);
      buttons.get(direction)?.classList.toggle('is-pressed', wanted);
    }
    slide.held = next;
  };

  const releaseAll = (): void => {
    slide.active = false;
    setDirections([]);
    for (const control of [...DPAD, ...FACE]) input.setTouch(player, control, false);
    root.querySelectorAll<HTMLButtonElement>('.gsn-touch-btn').forEach((button) => {
      button.classList.remove('is-pressed');
    });
    slide.held = [];
  };

  dpad.addEventListener('pointerdown', (event: PointerEvent): void => {
    slide.active = true;
    if (typeof dpad.setPointerCapture === 'function' && event.pointerId !== undefined) {
      dpad.setPointerCapture(event.pointerId);
    }
    const target = event.target as HTMLElement;
    const control = target.closest<HTMLElement>('[data-control]')?.dataset.control as
      TouchControl | undefined;
    if (control && DPAD.includes(control)) {
      // The per-button handler already latched this one; keep the tracker in sync.
      slide.held = [control];
    }
  });

  dpad.addEventListener('pointermove', (event: PointerEvent): void => {
    if (!slide.active) return;
    const box = dpad.getBoundingClientRect();
    const cell = box.width / 3;
    const col = Math.floor((event.clientX - box.left) / cell);
    const row = Math.floor((event.clientY - box.top) / cell);
    const next: TouchControl[] = [];
    if (row === 0) next.push('up');
    else if (row === 2) next.push('down');
    if (col === 0) next.push('left');
    else if (col === 2) next.push('right');
    setDirections(next);
  });

  const endSlide = (): void => {
    if (!slide.active) return;
    slide.active = false;
    // Clear from the manager state, not from the diff against `slide.held`:
    // `press()` latches the tapped direction on the button before the cluster's
    // pointerdown runs, and a pointerup on that button is deliberately ignored
    // while the slide is active. Trusting `held` leaves that direction stuck.
    setDirections([]);
    for (const direction of DPAD) input.setTouch(player, direction, false);
    root
      .querySelectorAll<HTMLButtonElement>(
        '.gsn-touch-btn--up, .gsn-touch-btn--down, .gsn-touch-btn--left, .gsn-touch-btn--right',
      )
      .forEach((button) => {
        button.classList.remove('is-pressed');
      });
    slide.held = [];
  };
  dpad.addEventListener('pointerup', endSlide);
  dpad.addEventListener('pointercancel', endSlide);
  dpad.addEventListener('lostpointercapture', endSlide);

  const face = doc.createElement('div');
  face.className = 'gsn-touch-controls__face';
  for (const control of FACE) {
    const button = makeButton(doc, input, player, control, slide, labels[control]);
    buttons.set(control, button);
    face.append(button);
  }

  root.append(dpad, face);
  host.append(root);

  // Coarse pointers are already covered by CSS; this handles hybrids where the
  // first touch happens before any button is visible.
  const activate = (): void => doc.body.classList.add(READY);
  win.addEventListener('touchstart', activate, { once: true, passive: true });
  if (typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches) {
    activate();
  }

  // A held button must never survive an app switch or a lost window focus.
  const onVisibility = (): void => {
    if (doc.hidden) releaseAll();
  };
  win.addEventListener('blur', releaseAll);
  doc.addEventListener('visibilitychange', onVisibility);
  undo.set(root, () => {
    // Once it is off the page, a button never hears that its finger was lifted.
    releaseAll();
    root.remove();
    doc.body.classList.remove(READY);
    win.removeEventListener('touchstart', activate);
    win.removeEventListener('blur', releaseAll);
    doc.removeEventListener('visibilitychange', onVisibility);
  });
  return root;
}

/**
 * Take the overlay off a page that goes on with controls of its own: nothing stays held, the page
 * gets back the room it had made, and no later touch brings any of it back.
 */
export function unmountTouchControls(root: HTMLElement): void {
  undo.get(root)?.();
  undo.delete(root);
}
