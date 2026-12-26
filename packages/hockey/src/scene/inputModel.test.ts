import { describe, expect, it } from 'vitest';
import { applyHumanKey, clearHeld, emptyHumanInput, moveVector, RINK_KEYS } from './inputModel';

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

  it('held keys clear on blur and the rink never owns Tab-adjacent page keys', () => {
    const st = emptyHumanInput();
    expect(applyHumanKey(st, 'KeyM', true)).toBe(false);
    expect(applyHumanKey(st, 'Tab', true)).toBe(true);
    expect(st.cycle).toBe(1);
    expect(applyHumanKey(st, 'KeyQ', true)).toBe(true);
    expect(st.cycle).toBe(0);
    expect(RINK_KEYS.has('KeyM')).toBe(false);
    applyHumanKey(st, 'ShiftLeft', true);
    applyHumanKey(st, 'Space', true);
    clearHeld(st);
    expect(st.turbo).toBe(false);
    expect(st.shoot).toBe(false);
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
});
