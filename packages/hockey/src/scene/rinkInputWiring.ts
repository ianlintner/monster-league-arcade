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
import { applyHumanKey, clearHeld, layoutKeys, ownsRinkKey, SOLO_LAYOUT } from './inputModel';
import type { HumanInputState, KeyLayout } from './inputModel';

/** One keyboard player: the state their keys write to and the keys they use. */
export interface KeySlot {
  input: HumanInputState;
  layout: KeyLayout;
}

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
 * `players` is one input state (solo keys) or one slot per player, each with
 * its own keys. `onKeyHeld` fires after a keydown the rink accepted (it is not
 * called on releases or on keys the page keeps).
 */
export function wireRinkInput(
  host: HTMLElement | null,
  players: HumanInputState | readonly KeySlot[],
  onKeyHeld: () => void,
): RinkKeyWiring {
  const slots: readonly KeySlot[] = isSlots(players)
    ? players
    : [{ input: players, layout: SOLO_LAYOUT }];
  const keys = new Set(slots.flatMap((slot) => [...layoutKeys(slot.layout)]));
  const clearAll = (): void => slots.forEach((slot) => clearHeld(slot.input));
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
    if (!ownsRinkKey(e.code, focused(), e.target, keys)) return;
    for (const slot of slots) applyHumanKey(slot.input, e.code, true, slot.layout);
    e.preventDefault();
    onKeyHeld();
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    // Release rule: if the rink latched this key on keydown, its keyup always
    // releases it — focus may have moved (Tab to the mute button) or the key
    // may be released over a control. Keys the rink never latched (Space on a
    // focused button, which must still click it) are left entirely to the page.
    const holders = slots.filter((slot) => slot.input.keys.has(e.code));
    if (holders.length === 0) return;
    for (const slot of holders) applyHumanKey(slot.input, e.code, false, slot.layout);
    e.preventDefault();
  };
  const onFocusOut = clearAll;
  const onBlur = clearAll;
  const onVisibility = (): void => {
    if (document.hidden) clearAll();
  };
  const onPointerDownOutside = (e: PointerEvent): void => {
    // A press on the chrome (mute, CRT, hub, pads) is the page's; drop any
    // steering target so a held drag cannot survive it. A second finger is
    // different: the first one is still down on the rink, so tapping SHOOT
    // with it must not stop the skater.
    if (!e.isPrimary) return;
    if (!focusHost || !(e.target instanceof Node) || focusHost.contains(e.target)) return;
    for (const slot of slots) slot.input.steer = null;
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
      clearAll();
      focusHost = null;
    },
    isFocused: focused,
    host: () => focusHost,
  };
}

function isSlots(players: HumanInputState | readonly KeySlot[]): players is readonly KeySlot[] {
  return Array.isArray(players);
}
