import { beforeEach, describe, expect, it } from 'vitest';
import { InputManager } from '@monster-league/shared-core';
import { wireOrderPads } from './hockeyPads';

describe('the order pads', () => {
  let input: InputManager | null;
  const pad = (order: string) =>
    document.querySelector<HTMLElement>(`[data-hockey-order="${order}"]`)!;
  function touch(order: string, type: string, pointerId = 1): Event {
    const e = new PointerEvent(type, { pointerId, bubbles: true, cancelable: true });
    pad(order).dispatchEvent(e);
    return e;
  }

  beforeEach(() => {
    document.body.replaceChildren();
    for (const order of ['shoot', 'pass', 'check', 'turbo', 'switch']) {
      const button = document.createElement('button');
      button.dataset.hockeyOrder = order;
      document.body.append(button);
    }
    input = new InputManager();
    wireOrderPads(document, () => input);
  });

  it.each([
    ['shoot', 'A'],
    ['pass', 'B'],
    ['check', 'C'],
    ['switch', 'SWITCH'],
    ['turbo', 'TURBO'],
  ] as const)('%s presses %s once and holds it until the finger is lifted', (order, button) => {
    expect(touch(order, 'pointerdown').defaultPrevented).toBe(true);
    expect(pad(order).dataset.pressed).toBe('true');
    expect(input!.poll(0)).toMatchObject({
      pressed: { [button]: true },
      buttons: { [button]: true },
    });
    expect(input!.poll(0)).toMatchObject({
      pressed: { [button]: false },
      buttons: { [button]: true },
    });
    touch(order, 'pointerup');
    expect(input!.poll(0).buttons[button]).toBe(false);
    expect(pad(order).dataset.pressed).toBe('false');
  });

  it('stays held until the last of two fingers is lifted', () => {
    touch('turbo', 'pointerdown', 1);
    touch('turbo', 'pointerdown', 2);
    touch('turbo', 'pointerup', 1);
    touch('turbo', 'pointerleave', 1);
    expect(input!.poll(0).buttons.TURBO).toBe(true);
    touch('turbo', 'pointercancel', 2);
    expect(input!.poll(0).buttons.TURBO).toBe(false);
  });

  it('presses the buttons of the match that is on, and none between matches', () => {
    const first = input!;
    input = null;
    // An error in a listener never reaches the test, so look at what the pad does.
    touch('shoot', 'pointerdown');
    expect(pad('shoot').dataset.pressed).toBe('true');
    touch('shoot', 'pointerup');
    expect(pad('shoot').dataset.pressed).toBe('false');
    input = new InputManager();
    touch('shoot', 'pointerdown');
    expect(first.poll(0).pressed.A).toBe(false);
    expect(input.poll(0).pressed.A).toBe(true);
  });
});
