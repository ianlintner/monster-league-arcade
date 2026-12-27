import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyHumanInput } from './inputModel';
import { wireRinkInput } from './rinkInputWiring';

/** Dispatch a bubbling key event from the given target (window listeners see it). */
function key(target: EventTarget, type: 'keydown' | 'keyup', code: string): KeyboardEvent {
  const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
}

describe('wireRinkInput', () => {
  let host: HTMLElement;
  let button: HTMLButtonElement;

  beforeEach(() => {
    document.body.replaceChildren();
    host = document.createElement('div');
    host.id = 'game';
    button = document.createElement('button');
    button.dataset.testid = 'mute-toggle';
    document.body.append(host, button);
  });

  it('does not own a keydown while the rink slot is unfocused', () => {
    const input = emptyHumanInput();
    const wiring = wireRinkInput(host, input, () => {});
    const e = key(document.body, 'keydown', 'Space');
    expect(e.defaultPrevented).toBe(false);
    expect(input.shoot).toBe(false);
    wiring.detach();
  });

  it('latches a keydown while focused and releases it even after focus moves to a control', () => {
    const input = emptyHumanInput();
    const held = vi.fn();
    const wiring = wireRinkInput(host, input, held);
    host.focus();
    const down = key(host, 'keydown', 'Space');
    expect(down.defaultPrevented).toBe(true);
    expect(input.shoot).toBe(true);
    expect(input.keys.has('Space')).toBe(true);
    expect(held).toHaveBeenCalledTimes(1);

    // Tab to the mute button (focusout clears held on a real focus move; in
    // jsdom the element stays in input.keys unless focusout fires, so fire it
    // to model the browser then simulate a still-held key released over it).
    button.focus();
    input.keys.add('Space');
    input.shoot = true;
    const up = key(button, 'keyup', 'Space');
    // The release is owned: the latched key is cleared and the event stopped
    // from doing anything else, regardless of where focus went. (`shoot` is a
    // one-shot edge drained by the next sim tick, so it stays latched.)
    expect(up.defaultPrevented).toBe(true);
    expect(input.keys.has('Space')).toBe(false);
    wiring.detach();
  });

  it('never touches a keyup the rink did not latch (Space on a focused button)', () => {
    const input = emptyHumanInput();
    const wiring = wireRinkInput(host, input, () => {});
    button.focus();
    const down = key(button, 'keydown', 'Space');
    const up = key(button, 'keyup', 'Space');
    expect(down.defaultPrevented).toBe(false);
    expect(up.defaultPrevented).toBe(false);
    expect(input.keys.size).toBe(0);
    wiring.detach();
  });

  it('clears held input on focusout and blur, and drops the slot pointerdown on detach', () => {
    const input = emptyHumanInput();
    const wiring = wireRinkInput(host, input, () => {});
    host.focus();
    key(host, 'keydown', 'ArrowUp');
    expect(input.up).toBe(true);
    host.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(input.up).toBe(false);

    key(host, 'keydown', 'ArrowUp');
    window.dispatchEvent(new Event('blur'));
    expect(input.up).toBe(false);

    // pointerdown on the slot focuses it
    host.focus();
    host.blur();
    host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.activeElement).toBe(host);

    // after detach the wiring's own pointerdown listener is gone: blurring and
    // pressing again does not focus the slot through it
    wiring.detach();
    host.blur();
    host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.activeElement).not.toBe(host);
  });
});
