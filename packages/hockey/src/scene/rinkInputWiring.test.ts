import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InputManager } from '@monster-league/shared-core';
import { createHockeyInput } from './inputModel';
import { wireRinkInput, type RinkInputWiring } from './rinkInputWiring';

describe('the rink on the page', () => {
  let host: HTMLElement;
  let button: HTMLButtonElement;
  let input: InputManager;
  let wiring: RinkInputWiring;
  const onRelease = vi.fn();
  const onPressOutside = vi.fn();

  beforeEach(() => {
    document.body.replaceChildren();
    host = document.createElement('div');
    button = document.createElement('button');
    document.body.append(host, button);
    onRelease.mockReset();
    onPressOutside.mockReset();
    input = createHockeyInput(1);
    wiring = wireRinkInput({ host, input, onRelease, onPressOutside });
  });
  afterEach(() => wiring.detach());

  function key(type: 'keydown' | 'keyup', code: string, more: KeyboardEventInit = {}) {
    const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...more });
    (document.activeElement ?? document.body).dispatchEvent(e);
    return e;
  }

  it('play keys count only while the rink has the focus', () => {
    expect(key('keydown', 'Space').defaultPrevented).toBe(false);
    expect(input.poll(0).pressed.A).toBe(false);
    host.focus();
    expect(wiring.isFocused()).toBe(true);
    expect(key('keydown', 'Space').defaultPrevented).toBe(true);
    expect(input.poll(0).pressed.A).toBe(true);
    key('keyup', 'Space');
    // A button keeps its own Space, before and after.
    button.focus();
    expect(key('keydown', 'Space').defaultPrevented).toBe(false);
    expect(input.poll(0)).toMatchObject({ pressed: { A: false }, buttons: { A: false } });
  });

  it('one press is one order, however long the key repeats', () => {
    host.focus();
    for (const [code, order] of [
      ['Space', 'A'],
      ['KeyE', 'B'],
      ['ShiftLeft', 'C'],
      ['KeyQ', 'SWITCH'],
    ] as const) {
      key('keydown', code);
      expect(input.poll(0).pressed[order], code).toBe(true);
      for (let i = 0; i < 5; i++) {
        key('keydown', code, { repeat: true });
        expect(input.poll(0).pressed[order], `${code} repeated`).toBe(false);
        expect(input.poll(0).buttons[order], `${code} is still held`).toBe(true);
      }
      key('keyup', code);
    }
  });

  it('pause works wherever the focus is, but Ctrl+P still prints', () => {
    button.focus();
    expect(key('keydown', 'KeyP').defaultPrevented).toBe(true);
    expect(input.poll(0).pressed.START).toBe(true);
    key('keyup', 'KeyP');
    host.focus();
    expect(key('keydown', 'KeyP', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(input.poll(0).pressed.START).toBe(false);
  });

  it('losing the focus lets go of keys, and only of keys', () => {
    host.focus();
    key('keydown', 'ShiftLeft');
    key('keydown', 'ArrowUp');
    input.setTouch(0, 'TURBO', true);
    button.focus();
    expect(input.poll(0)).toMatchObject({ y: 0, buttons: { C: false, TURBO: true } });
    expect(onRelease).not.toHaveBeenCalled();
    // A key let go over there is let go here too.
    host.focus();
    key('keydown', 'ArrowUp');
    button.focus();
    key('keyup', 'ArrowUp');
    host.focus();
    expect(input.poll(0).y).toBe(0);
  });

  it('lets go of everything when nobody is looking', () => {
    window.dispatchEvent(new Event('blur'));
    expect(onRelease).toHaveBeenCalledTimes(1);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onRelease).toHaveBeenCalledTimes(2);
    hidden.mockRestore();
  });

  it('a press on the rink focuses it; one outside ends a lost drag, a second finger does not', () => {
    const press = (target: Element, isPrimary: boolean) =>
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary }));
    press(host, true);
    expect(document.activeElement).toBe(host);
    expect(onPressOutside).not.toHaveBeenCalled();
    press(button, false);
    expect(onPressOutside).not.toHaveBeenCalled();
    press(button, true);
    expect(onPressOutside).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing behind', () => {
    host.focus();
    wiring.detach();
    key('keydown', 'Space');
    expect(input.poll(0).pressed.A).toBe(false);
    host.blur();
    host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.activeElement).not.toBe(host);
    window.dispatchEvent(new Event('blur'));
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true }));
    expect(onRelease).not.toHaveBeenCalled();
    expect(onPressOutside).not.toHaveBeenCalled();
  });
});
