/**
 * Page-level keyboard/focus wiring for the rink scene. Gameplay keys are scoped:
 * a keydown applies only while the rink slot (the canvas parent, made focusable
 * here) owns focus and never when the event came from an interactive control,
 * so Tab, Space on a focused button and the mute key stay the page's.
 *
 * A keydown the rink latched is ALWAYS released by its keyup, whatever holds
 * focus by then and even if the event target is a control: otherwise pressing
 * Space in the rink, then clicking the mute button before releasing, leaves the
 * rink's shot/turbo state stuck until a blur. A keyup that the rink never
 * latched (Space on a focused button, which must click it) is never touched.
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
 *
 * `onKeyHeld` fires after a keydown the rink accepted (it is not called on
 * releases or on keys the page keeps).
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
    // Scoped ownership on press: only a focused rink, never a control's keys.
    if (!ownsRinkKey(e.code, focused(), e.target)) return;
    if (!applyHumanKey(input, e.code, true)) return;
    e.preventDefault();
    onKeyHeld();
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    // Release rule: if the rink latched this key on keydown, its keyup always
    // releases it — focus may have moved (Tab to the mute button) or the key
    // may be released over a control. Keys the rink never latched (Space on a
    // focused button, which must still click it) are left entirely to the page.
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
  const onSlotPointerDown = (): void => {
    // A press on the rink gives it the keyboard (Tab/Enter/Space on the chrome
    // stay untouched). The page also has this listener; focusing twice is a
    // no-op, and this one is removed with the rest in detach().
    focusHost?.focus({ preventScroll: true });
  };
  if (focusHost) {
    focusHost.addEventListener('pointerdown', onSlotPointerDown);
    focusHost.addEventListener('focusout', onFocusOut);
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
      focusHost?.removeEventListener('pointerdown', onSlotPointerDown);
      focusHost?.removeEventListener('focusout', onFocusOut);
      clearHeld(input);
      focusHost = null;
    },
    isFocused: focused,
    host: () => focusHost,
  };
}
