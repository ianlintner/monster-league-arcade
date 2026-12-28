/**
 * The input says when each press was made. By that, whoever draws knows the picture it was for, and
 * he can look without taking anything from the game.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { InputManager } from './InputManager';

describe('the clock of the input', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  });

  it('orders presses and looks, and looking at the clock takes nothing', () => {
    const im = new InputManager();
    im.setKey('KeyJ', true);
    const picture = im.moment;
    im.setTouch(0, 'B', true);
    im.setKey('KeyZ', true);
    expect(im.moment).toBeGreaterThan(picture);
    const first = im.poll(0);
    expect(first.pressed).toMatchObject({ A: true, B: true, C: false });
    expect(first.came!.A).toBeLessThanOrEqual(picture);
    expect(first.came!.B).toBeGreaterThan(picture);
    expect(Object.keys(first.came!).sort()).toEqual(['A', 'B']);
    expect(first.polled).toBeGreaterThan(first.came!.B!);
    const second = im.poll(0);
    expect(second.came).toEqual({});
    expect(second.polled).toBeGreaterThan(first.polled!);
    const other = im.poll(1);
    expect(other.came!.A, 'the other player is told, too').toBeGreaterThan(picture);
  });

  it('names the last press of a button, whatever it was made with', () => {
    const im = new InputManager();
    im.setKey('KeyJ', true);
    im.setTouch(0, 'A', true);
    const between = im.moment;
    im.setKey('Space', true);
    expect(im.poll(0).came!.A).toBeGreaterThan(between);
    im.setTouch(0, 'A', true);
    const after = im.moment;
    expect(im.poll(0).came!.A).toBe(after);
  });

  it('hears a gamepad when it is asked', () => {
    const button = (pressed: boolean) => ({ pressed, touched: false, value: 0 });
    const buttons = new Array(16).fill(button(false));
    const pad = { buttons, axes: [0, 0] } as unknown as Gamepad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    const im = new InputManager();
    buttons[0] = button(true);
    im.sampleGamepads();
    const picture = im.moment;
    buttons[1] = button(true);
    const { came } = im.poll(0);
    expect(came!.A).toBeLessThanOrEqual(picture);
    expect(came!.B).toBeGreaterThan(picture);
  });

  it('tells where somebody pushes without taking his presses', () => {
    const im = new InputManager();
    const pad = { buttons: [], axes: [0, -1] } as unknown as Gamepad;
    im.setKey('KeyJ', true);
    im.setTouchStick(0, { x: 0.6, y: 0.8 });
    expect(im.direction(0)).toEqual({ x: 0.6, y: 0.8 });
    im.setKey('KeyA', true);
    expect(im.direction(0)).toMatchObject({ x: -1, y: 0 });
    expect(im.direction(1)).toEqual({ x: 0, y: 0 });
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    expect(im.direction(0), 'the pad comes first').toEqual({ x: 0, y: -1 });
    expect(im.poll(0)).toMatchObject({ x: 0, y: -1, pressed: { A: true } });
  });
});
