/**
 * Page-level keyboard/focus wiring for the rink scene. Gameplay keys are scoped:
 * they apply only while the rink slot (the canvas parent, made focusable here)
 * owns focus, and never when the key event came from an interactive control.
 * Tab, Space on a focused button and the mute key therefore stay the page's.
 */
import { applyHumanKey, clearHeld, ownsRinkKey } from './inputModel';
import type { HumanInputState } from './inputModel';

export interface RinkKeyWiring {
  /** Remove every listener and drop held keys. */
  detach(): void;
  /** True while the rink slot owns focus. Read per key event, never mirrored. */
  isFocused(): boolean;
  /** The focusable slot wrapping the canvas. */
  host(): HTMLElement | null;
}

/**
 * Attach window-level key listeners plus focus tracking for the rink. `host`
 * is the element wrapping the canvas; if it has no tabindex one is added and
 * marked with data-hockey-focus="rink" so the page/tests can find it.
 */
export function wireRinkInput(
  host: HTMLElement | null,
  input: HumanInputState,
  onKeyHeld: () => void,
): RinkKeyWiring {
  let focusHost = host;
  if (focusHost && !focusHost.hasAttribute('tabindex')) {
    focusHost.setAttribute('tabindex', '0');
    focusHost.dataset.hockeyFocus = 'rink';
  }
  const focused = (): boolean => {
    const active = document.activeElement;
    if (!focusHost || !active) return false;
    return active === focusHost || focusHost.contains(active);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Scoped ownership: only a focused rink, never a control's own keys.
    if (!ownsRinkKey(e.code, focused(), e.target)) return;
    if (!applyHumanKey(input, e.code, true)) return;
    e.preventDefault();
    onKeyHeld();
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    // Only keys this rink latched are ours to release; a key-up from a control
    // that never went through onKeyDown (Space on a focused button, which must
    // click it) is never preventDefault'ed.
    if (!ownsRinkKey(e.code, focused(), e.target)) return;
    if (!input.keys.has(e.code)) return;
    applyHumanKey(input, e.code, false);
    e.preventDefault();
  };
  const onFocusOut = (): void => clearHeld(input);
  const onBlur = (): void => clearHeld(input);
  const onVisibility = (): void => {
    if (document.hidden) clearHeld(input);
  };
  const onPointerDownOutside = (e: PointerEvent): void => {
    // A press on the chrome (mute, CRT, hub, pads) is the page's; drop any
    // steering target so a held drag cannot survive it.
    if (!focusHost || !(e.target instanceof Node) || focusHost.contains(e.target)) return;
    input.steer = null;
  };
  if (focusHost) {
    const slot = focusHost;
    slot.addEventListener('pointerdown', () => slot.focus({ preventScroll: true }));
    slot.addEventListener('focusout', onFocusOut);
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('pointerdown', onPointerDownOutside, true);
  document.addEventListener('visibilitychange', onVisibility);
  return {
    detach: () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerdown', onPointerDownOutside, true);
      document.removeEventListener('visibilitychange', onVisibility);
      focusHost?.removeEventListener('focusout', onFocusOut);
      clearHeld(input);
      focusHost = null;
    },
    isFocused: focused,
    host: () => focusHost,
  };
}
