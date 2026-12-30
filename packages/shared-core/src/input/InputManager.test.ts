import { describe, expect, it } from 'vitest';
import { InputManager, digitalDirection, normalizeDirection } from './InputManager';

describe('InputManager', () => {
  it('maps P1 WASD/JKL and P2 arrows/ZXC independently', () => {
    const im = new InputManager();
    im.setKey('KeyD', true);
    im.setKey('KeyJ', true);
    im.setKey('ArrowUp', true);
    im.setKey('KeyC', true);
    const p1 = im.poll(0);
    const p2 = im.poll(1);
    expect(p1.x).toBe(1);
    expect(p1.buttons.A).toBe(true);
    expect(p1.buttons.C).toBe(false);
    expect(p2.y).toBe(-1);
    expect(p2.buttons.C).toBe(true);
  });

  it('normalises diagonals and applies deadzone', () => {
    const d = digitalDirection(true, false, false, true);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
    expect(normalizeDirection(0.1, 0.1)).toEqual({ x: 0, y: 0 });
    expect(Math.hypot(...Object.values(normalizeDirection(3, 4)))).toBeCloseTo(1);
  });

  it('supports touch buttons and DOM key events', () => {
    const im = new InputManager();
    im.attach(window);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK' }));
    expect(im.poll(0).buttons.B).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK' }));
    expect(im.poll(0).buttons.B).toBe(false);
    im.setTouch(0, 'START', true);
    expect(im.poll(0).buttons.START).toBe(true);
    im.detach();
  });

  it('prevents default scroll on mapped keys only', () => {
    const im = new InputManager();
    im.attach(window);
    const space = new KeyboardEvent('keydown', { code: 'Space', cancelable: true });
    window.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
    const other = new KeyboardEvent('keydown', { code: 'KeyQ', cancelable: true });
    window.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    im.detach();
  });

  it('does not block native activation on interactive elements', () => {
    const im = new InputManager();
    im.attach(window);
    const btn = document.createElement('button');
    const a = document.createElement('a');
    a.href = '#x';
    const canvas = document.createElement('canvas');
    document.body.append(btn, a, canvas);
    const fire = (el: Element, code: string) => {
      const ev = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    for (const code of ['Space', 'Enter']) {
      expect(fire(btn, code)).toBe(false);
      expect(fire(a, code)).toBe(false);
    }
    for (const code of ['Space', 'ArrowUp', 'ArrowDown']) {
      expect(fire(document.body, code)).toBe(true);
      expect(fire(canvas, code)).toBe(true);
    }
    btn.remove();
    a.remove();
    canvas.remove();
    im.detach();
  });

  it('indexes gamepads by slot without compacting', () => {
    const pad = { buttons: [], axes: [1, 0] } as unknown as Gamepad;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [null, pad],
    });
    const im = new InputManager();
    expect(im.poll(0).x).toBe(0);
    expect(im.poll(1).x).toBe(1);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  });

  it('delivers an edge press exactly once (a tap between two polls)', () => {
    const im = new InputManager();
    // Key down then up before the first poll — a fast 30ms tap.
    im.setKey('KeyJ', true);
    im.setKey('KeyJ', false);
    expect(im.poll(0).pressed.A).toBe(true);
    // The latch is consumed: the next poll reports no press.
    expect(im.poll(0).pressed.A).toBe(false);
    // A held key stays held, but only edges once.
    im.setKey('KeyL', true);
    expect(im.poll(0).pressed.C).toBe(true);
    expect(im.poll(0).buttons.C).toBe(true);
    expect(im.poll(0).pressed.C).toBe(false);
  });

  it('delivers a DOM keydown press edge per poll', () => {
    const im = new InputManager();
    im.attach(window);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK' }));
    expect(im.poll(0).pressed.B).toBe(true);
    expect(im.poll(0).pressed.B).toBe(false);
    im.detach();
  });

  it('ignores OS auto-repeat keydowns (no fresh press edge)', () => {
    const im = new InputManager();
    im.attach(window);
    // A genuine keydown latches an edge.
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' }));
    expect(im.poll(0).pressed.C).toBe(true);
    // An auto-repeat of the same held key must NOT latch a new edge.
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL', repeat: true }));
    expect(im.poll(0).pressed.C).toBe(false);
    // The key is still held (level state), just not freshly pressed.
    expect(im.poll(0).buttons.C).toBe(true);
    im.detach();
  });

  it('does not latch a press edge for keys typed into an editable field', () => {
    const im = new InputManager();
    im.attach(window);
    const input = document.createElement('input');
    document.body.append(input);
    const ev = new KeyboardEvent('keydown', { code: 'KeyJ', bubbles: true, cancelable: true });
    input.dispatchEvent(ev);
    // No edge queued, and the native behaviour is not blocked.
    expect(im.poll(0).pressed.A).toBe(false);
    expect(ev.defaultPrevented).toBe(false);
    input.remove();
    im.detach();
  });

  it('clears pending press edges on window blur', () => {
    const im = new InputManager();
    im.attach(window);
    // A P2 code the scene never polls for (poll(1) is unused) still latches.
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC' }));
    window.dispatchEvent(new KeyboardEvent('blur'));
    // After blur the stale latch must be gone, not re-fired on a later poll.
    expect(im.poll(1).pressed.C).toBe(false);
    im.detach();
  });

  it('detects a gamepad button false→true transition as a press edge', () => {
    const btn = (pressed: boolean) => ({ pressed, touched: false, value: 0 });
    const buttons = new Array(16).fill(btn(false));
    buttons[0] = btn(true);
    const pad = { buttons, axes: [0, 0] } as unknown as Gamepad;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [pad],
    });
    const im = new InputManager();
    expect(im.poll(0).pressed.A).toBe(true);
    expect(im.poll(0).buttons.A).toBe(true);
    // Still held, but no longer a fresh edge.
    expect(im.poll(0).pressed.A).toBe(false);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  });

  it('latches a brief gamepad press sampled before the frame poll, then clears it', () => {
    // Reproduces issue #25: a ~30 ms tap begins and ends *between* two 60 Hz
    // polls. A plain `poll()` would never see the button down; the per-frame
    // `sampleGamepads()` tick records the rising edge so the next poll delivers
    // it once and only once.
    const btn = (pressed: boolean) => ({ pressed, touched: false, value: 0 });
    const buttons = new Array(16).fill(btn(false));
    const pad = { buttons, axes: [0, 0] } as unknown as Gamepad;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [pad],
    });
    const im = new InputManager();
    // Baseline: both sample and poll see the released button.
    im.sampleGamepads();
    expect(im.poll(0).pressed.A).toBe(false);

    // Tap: down → sample (frame boundary) → up, all before another poll.
    buttons[2] = btn(true); // button 2 = C
    im.sampleGamepads();
    buttons[2] = btn(false);
    // Extra samples while released must not erase the latched edge.
    im.sampleGamepads();
    const polled = im.poll(0);
    expect(polled.pressed.C).toBe(true);
    expect(polled.buttons.C).toBe(false); // released before the poll
    expect(im.poll(0).pressed.C).toBe(false); // consumed exactly once

    // A second tap latches again only after a fresh release→press transition.
    buttons[2] = btn(true);
    im.sampleGamepads();
    expect(im.poll(0).pressed.C).toBe(true);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  });

  it("keeps each player's gamepad latch separate", () => {
    const btn = (pressed: boolean) => ({ pressed, touched: false, value: 0 });
    const buttons1 = new Array(16).fill(btn(false));
    buttons1[0] = btn(true);
    const pad1 = { buttons: buttons1, axes: [0, 0] } as unknown as Gamepad;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [null, pad1],
    });
    const im = new InputManager();
    im.sampleGamepads();
    buttons1[0] = btn(false);
    expect(im.poll(0).pressed.A).toBe(false);
    expect(im.poll(1).pressed.A).toBe(true);
    expect(im.poll(1).pressed.A).toBe(false);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  });

  it('drives pick → snap with a mocked Gamepad (A then C press edges)', () => {
    // A mocked Gamepad whose face buttons we flip between polls. The scene maps
    // A (button 0) to the play pick and C (button 2) to the snap; here we assert
    // the InputManager delivers those as distinct, ordered press edges so a
    // gamepad-only player can drive the whole pick → snap flow.
    const btn = (pressed: boolean) => ({ pressed, touched: false, value: 0 });
    const buttons = new Array(16).fill(btn(false));
    const pad = { buttons, axes: [0, 0] } as unknown as Gamepad;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [pad],
    });
    const im = new InputManager();

    // Pick: press A (button 0), poll, release.
    buttons[0] = btn(true);
    const pick = im.poll(0);
    expect(pick.pressed.A).toBe(true);
    expect(pick.pressed.C).toBe(false);
    buttons[0] = btn(false);
    im.poll(0); // consume the release

    // Snap: press C (button 2), poll.
    buttons[2] = btn(true);
    const snap = im.poll(0);
    expect(snap.pressed.C).toBe(true);
    expect(snap.pressed.A).toBe(false);

    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  });

  describe('one set of rules for every device', () => {
    const button = (pressed: boolean) => ({ pressed, touched: false, value: 0 });
    function plugIn(buttons: ReturnType<typeof button>[]) {
      const pad = { buttons, axes: [0, 0] } as unknown as Gamepad;
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
      return () =>
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
    }

    it('a button is held while any key, finger or gamepad holds it', () => {
      const buttons = new Array(16).fill(button(false));
      const unplug = plugIn(buttons);
      const im = new InputManager();
      const hold = {
        key: (on: boolean) => im.setKey('KeyL', on),
        finger: (on: boolean) => im.setTouch(0, 'C', on),
        pad: (on: boolean) => void (buttons[2] = button(on)),
      };
      for (const first of ['key', 'finger', 'pad'] as const)
        for (const second of ['key', 'finger', 'pad'] as const) {
          if (first === second) continue;
          hold[first](true);
          hold[second](true);
          expect(im.poll(0).buttons.C).toBe(true);
          hold[second](false);
          expect(im.poll(0).buttons.C, `${first} still holds it`).toBe(true);
          hold[first](false);
          expect(im.poll(0).buttons.C, 'nobody holds it').toBe(false);
        }
      unplug();
    });

    it('takes a game with its own keys and extra buttons', () => {
      const none = { up: [], down: [], left: [], right: [], A: [], B: [], C: [], START: [] };
      const im = new InputManager({ 0: { ...none, A: ['KeyF'], SWITCH: ['KeyQ'] }, 1: none });
      im.setKey('KeyJ', true);
      expect(im.poll(0).pressed.A).toBe(false);
      expect(im.keysOf(0).A, 'for prompts that name them').toEqual(['KeyF']);
      im.setKey('KeyF', true);
      im.setKey('KeyQ', true);
      im.setTouch(0, 'TURBO', true);
      const snap = im.poll(0);
      expect(snap.pressed).toMatchObject({ A: true, SWITCH: true, TURBO: true });
      expect(im.poll(0)).toMatchObject({
        pressed: { A: false, SWITCH: false, TURBO: false },
        buttons: { A: true, SWITCH: true, TURBO: true },
      });
    });

    it('a finger on the field steers in any direction until it is lifted; keys come first', () => {
      const im = new InputManager();
      im.setTouchStick(0, { x: 0.6, y: -0.8 });
      expect(im.poll(0)).toMatchObject({ x: 0.6, y: -0.8 });
      expect(im.poll(1)).toMatchObject({ x: 0, y: 0 });
      im.setKey('KeyA', true);
      expect(im.poll(0)).toMatchObject({ x: -1, y: 0 });
      im.setKey('KeyA', false);
      expect(im.poll(0)).toMatchObject({ x: 0.6, y: -0.8 });
      im.setTouchStick(0, null);
      expect(im.poll(0)).toMatchObject({ x: 0, y: 0 });
    });

    it('a page can keep presses for itself, and a release always gets through', () => {
      const im = new InputManager();
      let playing = false;
      im.attach(window, () => playing);
      const key = (type: string) => {
        const e = new KeyboardEvent(type, { code: 'Space', cancelable: true });
        window.dispatchEvent(e);
        return e.defaultPrevented;
      };
      expect(key('keydown')).toBe(false);
      expect(im.poll(0)).toMatchObject({ pressed: { A: false }, buttons: { A: false } });
      playing = true;
      expect(key('keydown')).toBe(true);
      expect(im.poll(0).buttons.A).toBe(true);
      playing = false;
      key('keyup');
      expect(im.poll(0).buttons.A).toBe(false);
      im.detach();
    });

    it('releaseKeys leaves fingers alone; release lets go of both', () => {
      const im = new InputManager();
      const press = () => {
        im.setKey('KeyJ', true);
        im.setTouch(0, 'B', true);
        im.setTouchStick(0, { x: 1, y: 0 });
      };
      press();
      im.releaseKeys();
      expect(im.poll(0)).toMatchObject({
        x: 1,
        buttons: { A: false, B: true },
        pressed: { A: false, B: true },
      });
      press();
      im.release();
      expect(im.poll(0)).toMatchObject({
        x: 0,
        buttons: { A: false, B: false },
        pressed: { A: false, B: false },
      });
    });

    it('consumes overlay buttons independently per pad until each one returns to neutral', () => {
      const im = new InputManager();
      const pads = [0, 1].map(() => ({
        buttons: Array.from({ length: 16 }, () => button(false)),
        axes: [0, 0],
      }));
      const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
      try {
        const down = { A: true, B: true, C: true, START: true, SWITCH: true };
        const up = { A: false, B: false, C: false, START: false, SWITCH: false };
        for (const pad of pads) {
          for (const index of [0, 1, 2, 3, 9]) pad.buttons[index] = button(true);
        }
        im.releaseForOverlay();
        for (const player of [0, 1] as const) {
          expect(im.poll(player)).toMatchObject({ pressed: up, buttons: up });
        }
        // A legitimate second device can still use the same action.
        im.setTouch(0, 'C', true);
        expect(im.poll(0)).toMatchObject({ pressed: { C: true }, buttons: { C: true } });
        im.setTouch(0, 'C', false);
        pads[0]!.buttons[0] = button(false);
        expect(im.poll(0)).toMatchObject({ pressed: up, buttons: up });
        pads[0]!.buttons[0] = button(true);
        const onlyA = { ...up, A: true };
        expect(im.poll(0)).toMatchObject({ pressed: onlyA, buttons: onlyA });
        expect(im.poll(1)).toMatchObject({ pressed: up, buttons: up });
        for (const pad of pads) pad.buttons.fill(button(false));
        im.sampleGamepads();
        for (const player of [0, 1] as const) {
          expect(im.poll(player)).toMatchObject({ pressed: up, buttons: up });
          pads[player]!.buttons.fill(button(true));
          expect(im.poll(player)).toMatchObject({ pressed: down, buttons: down });
          expect(im.poll(player)).toMatchObject({ pressed: up, buttons: down });
        }
      } finally {
        if (original) Object.defineProperty(navigator, 'getGamepads', original);
        else Reflect.deleteProperty(navigator, 'getGamepads');
      }
    });

    it('does not charge from key repeat after opening or dismissing the guide', () => {
      const im = new InputManager();
      im.attach(window);
      try {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' }));
        im.releaseForOverlay();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL', repeat: true }));
        expect(im.poll(0)).toMatchObject({ pressed: { C: false }, buttons: { C: false } });
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyL' }));
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' }));
        expect(im.poll(0)).toMatchObject({ pressed: { C: true }, buttons: { C: true } });
      } finally {
        im.detach();
      }
    });

    it('a gamepad button that is down during a release is not a new press afterwards', () => {
      const buttons = new Array(16).fill(button(false));
      const unplug = plugIn(buttons);
      const im = new InputManager();
      buttons[0] = button(true);
      im.release();
      expect(im.poll(0)).toMatchObject({ pressed: { A: false }, buttons: { A: true } });
      buttons[0] = button(false);
      im.poll(0);
      buttons[0] = button(true);
      expect(im.poll(0).pressed.A).toBe(true);
      unplug();
    });
  });
});
