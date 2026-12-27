/** The order pads under the rink: player one's buttons on the shared InputManager. */
import type { InputManager } from '@monster-league/shared-core';

/** CHECK is the same button as Shift, so holding it is turbo too; TURBO is only turbo. */
const PAD_BUTTONS: Record<string, string> = {
  shoot: 'A',
  pass: 'B',
  check: 'C',
  turbo: 'TURBO',
  switch: 'SWITCH',
};

/** `controls` is asked on every press: each match has its own manager, the pads stay. */
export function wireOrderPads(root: ParentNode, controls: () => InputManager | null): void {
  root.querySelectorAll<HTMLElement>('[data-hockey-order]').forEach((pad) => {
    const button = PAD_BUTTONS[pad.dataset.hockeyOrder ?? ''];
    if (!button) return;
    /** Held until the last of them is lifted. */
    const fingers = new Set<number>();
    const down = (e: PointerEvent): void => {
      e.preventDefault();
      fingers.add(e.pointerId);
      controls()?.setTouch(0, button, true);
      pad.dataset.pressed = 'true';
    };
    const up = (e: PointerEvent): void => {
      if (!fingers.delete(e.pointerId) || fingers.size > 0) return;
      controls()?.setTouch(0, button, false);
      pad.dataset.pressed = 'false';
    };
    pad.addEventListener('pointerdown', down);
    for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const)
      pad.addEventListener(end, up);
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    // Keep the focus on the rink: losing it would let go of every held key.
    pad.addEventListener('mousedown', (e) => e.preventDefault());
  });
}
