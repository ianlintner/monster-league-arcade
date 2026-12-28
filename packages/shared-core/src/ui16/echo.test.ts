import { describe, expect, it } from 'vitest';
import { emptySnapshot, type InputSnapshot } from '../input/InputManager';
import { Echo } from './echo';

const press = (button: 'A' | 'B' | 'C'): InputSnapshot => {
  const snap = emptySnapshot();
  return { ...snap, pressed: { ...snap.pressed, [button]: true } };
};
const push = (x: number): InputSnapshot => ({ ...emptySnapshot(), x });

describe('the sound of a press', () => {
  it('comes when the screen says something else after it, and only once', () => {
    const echo = new Echo();
    echo.hear('Skeletons', 0);
    echo.press(press('A'), 1);
    expect(echo.hear('Skeletons', 1)).toBeNull();
    expect(echo.hear('Match-up', 1.05)).toBe('button');
    expect(echo.hear('Kick off', 1.1)).toBeNull();
  });

  it('tells a step from a button, and a held stick is one step', () => {
    const echo = new Echo();
    echo.hear('one', 0);
    echo.press(push(1), 1);
    expect(echo.hear('two', 1)).toBe('step');
    echo.press(push(1), 1.05);
    expect(echo.hear('three', 1.05)).toBeNull();
    echo.press(push(0), 1.1);
    echo.press(push(-1), 1.2);
    expect(echo.hear('two', 1.2)).toBe('step');
  });

  it('stays away for a press that does nothing and for news that come by themselves', () => {
    const echo = new Echo();
    echo.hear('cards', 0);
    expect(echo.hear('touchdown', 1)).toBeNull();
    echo.press(press('B'), 2);
    expect(echo.hear('touchdown', 2.1)).toBeNull();
    expect(echo.hear('cards', 2.5)).toBeNull();
  });
});
