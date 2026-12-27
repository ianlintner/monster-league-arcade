import { describe, expect, it } from 'vitest';
import {
  applyHumanKey,
  clearHeld,
  DUO_LAYOUTS,
  emptyHumanInput,
  isInteractiveTarget,
  moveVector,
  ownsRinkKey,
  RINK_KEYS,
} from './inputModel';

describe('hockey input model', () => {
  it('a released pointer never steers, and keyboard takes over', () => {
    const st = emptyHumanInput();
    st.steer = { x: 900, y: 500 };
    expect(moveVector(st, { x: 400, y: 200 }).x).toBeGreaterThan(0);
    // Release (or cancel) clears steering: nothing is held, no movement.
    st.steer = null;
    expect(moveVector(st, { x: 400, y: 200 })).toEqual({ x: 0, y: 0 });
    // ArrowUp held while a pointer is released moves straight up, not down-right.
    applyHumanKey(st, 'ArrowUp', true);
    st.steer = null;
    expect(moveVector(st, { x: 400, y: 200 })).toEqual({ x: 0, y: -1 });
  });

  it('keyboard wins over a held pointer', () => {
    const st = emptyHumanInput();
    st.steer = { x: 900, y: 500 };
    applyHumanKey(st, 'ArrowUp', true);
    expect(moveVector(st, { x: 400, y: 200 })).toEqual({ x: 0, y: -1 });
  });

  it('never owns Tab or the mute key; Q and E cycle skaters only when the rink is focused', () => {
    const st = emptyHumanInput();
    expect(applyHumanKey(st, 'KeyM', true)).toBe(false);
    expect(applyHumanKey(st, 'Tab', true)).toBe(false);
    expect(RINK_KEYS.has('KeyM')).toBe(false);
    expect(RINK_KEYS.has('Tab')).toBe(false);
    // Neither is ever owned, even in a fully focused rink.
    expect(ownsRinkKey('KeyM', true, null)).toBe(false);
    // Tab is a page key: focus moves, the rink never latches a cycle from it.
    expect(ownsRinkKey('Tab', true, null)).toBe(false);
    // With the rink focused, Q/E cycle skaters.
    expect(ownsRinkKey('KeyQ', true, null)).toBe(true);
    expect(ownsRinkKey('KeyE', true, null)).toBe(true);
    applyHumanKey(st, 'KeyQ', true);
    expect(st.cycle).toBe(-1);
    applyHumanKey(st, 'KeyE', true);
    expect(st.cycle).toBe(-1);
    expect(st.pass).toBe(true);
  });

  it('keeps keys scoped: unfocused rink or a focused control never yields gameplay keys', () => {
    // Not focused: every gameplay key passes through to the page.
    for (const code of ['ArrowUp', 'Space', 'KeyE', 'ShiftLeft', 'KeyQ']) {
      expect(ownsRinkKey(code, false, null)).toBe(false);
    }
    // A key event from an interactive control is never the rink's, even if focused.
    const button = document.createElement('button');
    const link = document.createElement('a');
    link.href = '/';
    const plain = document.createElement('div');
    expect(isInteractiveTarget(button)).toBe(true);
    expect(isInteractiveTarget(link)).toBe(true);
    expect(isInteractiveTarget(plain)).toBe(false);
    expect(ownsRinkKey('Space', true, button)).toBe(false);
    expect(ownsRinkKey('Tab', true, button)).toBe(false);
    // Focused rink with no interactive target: gameplay keys are owned.
    expect(ownsRinkKey('Space', true, plain)).toBe(true);
  });

  it('held keys clear on blur', () => {
    const st = emptyHumanInput();
    applyHumanKey(st, 'ShiftLeft', true);
    applyHumanKey(st, 'Space', true);
    applyHumanKey(st, 'ArrowLeft', true);
    clearHeld(st);
    expect(st.turbo).toBe(false);
    expect(st.shoot).toBe(false);
    expect(st.left).toBe(false);
    expect(st.keys.size).toBe(0);
    expect(moveVector(st, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('keyup of one shift key does not drop turbo while the other is held', () => {
    const st = emptyHumanInput();
    applyHumanKey(st, 'ShiftLeft', true);
    applyHumanKey(st, 'ShiftRight', true);
    applyHumanKey(st, 'ShiftLeft', false);
    expect(st.turbo).toBe(true);
    applyHumanKey(st, 'ShiftRight', false);
    expect(st.turbo).toBe(false);
  });

  it('latches one-shot orders once per keydown', () => {
    const st = emptyHumanInput();
    applyHumanKey(st, 'Space', true);
    applyHumanKey(st, 'Space', true);
    expect(st.shoot).toBe(true);
    st.shoot = false;
    applyHumanKey(st, 'Space', false);
    expect(st.shoot).toBe(false);
  });

  it('a gamepad vector skates, yields to the keyboard, and clears on blur', () => {
    const st = emptyHumanInput();
    st.pad = { x: 0, y: -1 };
    expect(moveVector(st, { x: 400, y: 200 })).toEqual({ x: 0, y: -1 });
    // Held keyboard direction still wins over the stick.
    applyHumanKey(st, 'ArrowRight', true);
    expect(moveVector(st, { x: 400, y: 200 })).toEqual({ x: 1, y: 0 });
    applyHumanKey(st, 'ArrowRight', false);
    expect(moveVector(st, { x: 400, y: 200 })).toEqual({ x: 0, y: -1 });
    clearHeld(st);
    expect(st.pad).toBeNull();
    expect(moveVector(st, { x: 400, y: 200 })).toEqual({ x: 0, y: 0 });
  });
});

describe('two players on one keyboard', () => {
  const [one, two] = DUO_LAYOUTS;

  it('gives each player a full set of orders and no key to both', () => {
    const used = (layout: (typeof DUO_LAYOUTS)[number]) => Object.values(layout).flat();
    expect(used(one).filter((code) => used(two).includes(code))).toEqual([]);
    for (const layout of DUO_LAYOUTS)
      for (const codes of Object.values(layout)) expect(codes.length).toBeGreaterThan(0);
    // The page keeps mute, pause and focus movement.
    for (const code of ['KeyM', 'KeyP', 'Tab', 'Escape', 'Enter'])
      expect([...used(one), ...used(two)]).not.toContain(code);
  });

  it('keeps the arrows away from player one and WASD away from player two', () => {
    const a = emptyHumanInput();
    const b = emptyHumanInput();
    expect(applyHumanKey(a, 'ArrowUp', true, one)).toBe(false);
    expect(applyHumanKey(b, 'ArrowUp', true, two)).toBe(true);
    expect(applyHumanKey(b, 'KeyW', true, two)).toBe(false);
    expect(moveVector(a, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(moveVector(b, { x: 0, y: 0 })).toEqual({ x: 0, y: -1 });
    expect(applyHumanKey(b, 'KeyZ', true, two)).toBe(true);
    expect(b.shoot).toBe(true);
    expect(a.shoot).toBe(false);
  });

  it('solo play also takes the arcade J, K and L buttons', () => {
    const st = emptyHumanInput();
    applyHumanKey(st, 'KeyJ', true);
    applyHumanKey(st, 'KeyK', true);
    applyHumanKey(st, 'KeyL', true);
    expect([st.shoot, st.pass, st.check, st.turbo]).toEqual([true, true, true, true]);
    applyHumanKey(st, 'KeyL', false);
    expect(st.turbo).toBe(false);
  });
});
