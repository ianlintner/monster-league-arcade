/**
 * Connects the shared InputManager to the rink on the page. The manager holds every key, finger
 * and gamepad; this file only knows the page, and so decides when a key press is the game's:
 *
 * - Play keys count while the rink slot (the canvas parent, made focusable here) has the focus.
 *   A press on a button or in a field is never one of them, so Tab, and Space on the sound
 *   button, keep working as everywhere else on the web.
 * - Pause counts wherever the focus is: also after a click on the sound button, and on the
 *   pause menu itself.
 * - Browser shortcuts (Ctrl+P, Cmd+S) are never the game's.
 *
 * Keys are let go when the rink loses the focus; fingers and gamepads do not depend on it.
 * Everything is let go when the page goes out of sight.
 */
import {
  isInteractiveOrEditableTarget,
  KEY_MAPS,
  type InputManager,
} from '@monster-league/shared-core';

export interface RinkInputOptions {
  /** The focusable slot wrapping the canvas. */
  host: HTMLElement | null;
  input: InputManager;
  /** Nothing may stay held or queued: nobody is looking at the page any more. */
  onRelease: () => void;
  /** A press outside the rink: a drag that lost its release must not steer on. */
  onPressOutside: () => void;
}

export interface RinkInputWiring {
  /** Remove every listener. */
  detach(): void;
  /** True while the rink slot has the focus. */
  isFocused(): boolean;
}

export function wireRinkInput(options: RinkInputOptions): RinkInputWiring {
  const { host, input, onRelease, onPressOutside } = options;
  if (host && !host.hasAttribute('tabindex')) {
    host.setAttribute('tabindex', '0');
    host.dataset.hockeyFocus = 'rink';
  }
  const isFocused = (): boolean => host?.contains(document.activeElement) ?? false;
  const owns = (e: KeyboardEvent): boolean => {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (KEY_MAPS[0].START.includes(e.code)) return true;
    return isFocused() && !isInteractiveOrEditableTarget(e.target);
  };
  const onFocusOut = (): void => input.releaseKeys();
  const onVisibility = (): void => {
    if (document.hidden) onRelease();
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (!host || !(e.target instanceof Node)) return;
    // A press on the rink gives it the keyboard. A second finger elsewhere is an order pad:
    // the first one is still down on the ice, so tapping SHOOT must not stop the skater.
    if (host.contains(e.target)) host.focus({ preventScroll: true });
    else if (e.isPrimary) onPressOutside();
  };
  input.attach(window, owns);
  host?.addEventListener('focusout', onFocusOut);
  window.addEventListener('blur', onRelease);
  window.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('visibilitychange', onVisibility);
  return {
    detach: () => {
      input.detach();
      host?.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('blur', onRelease);
      window.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('visibilitychange', onVisibility);
    },
    isFocused,
  };
}
