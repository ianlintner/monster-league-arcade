import { beforeAll, describe, expect, it, vi } from 'vitest';
import { InputManager, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import { UiHost, type Screen } from './host';
import { testArt } from './testKit';

let art: Art;
beforeAll(() => {
  art = testArt();
});

describe('on the page', () => {
  const setup = (screen: Screen, poll?: boolean) => {
    const input = new InputManager();
    const parent = document.createElement('div');
    document.body.append(parent);
    const host = new UiHost({ parent, input, art, poll });
    host.show(screen);
    return { host, input, parent, now: performance.now() };
  };
  const point = (type: string, x: number, y: number, id = 1): Event =>
    Object.assign(new Event(type, { cancelable: true, bubbles: true }), {
      clientX: x,
      clientY: y,
      pointerId: id,
      button: 0,
      pointerType: 'touch',
    });

  it('fills the window without taking space on the page', () => {
    const { host, parent } = setup({ draw: () => [] });
    expect(host.canvas.style.position).toBe('fixed');
    expect(parseFloat(host.canvas.style.width)).toBeGreaterThanOrEqual(window.innerWidth);
    expect(host.canvas.getAttribute('aria-hidden')).toBe('true');
    expect(host.live.root.style.position).toBe('absolute');
    host.destroy();
    expect(parent.childElementCount).toBe(0);
  });

  it('turns a touch into a real button press, held until the finger lifts', () => {
    const seen: InputSnapshot[] = [];
    const { host, now } = setup({
      draw: () => [{ id: 'A', box: { x: 0, y: 0, w: 60, h: 60 } }],
      input: (s) => void seen.push(s),
    });
    host.tick(now + 16);
    host.canvas.dispatchEvent(point('pointerdown', 20, 20));
    host.tick(now + 32);
    host.tick(now + 48);
    host.canvas.dispatchEvent(point('pointerup', 20, 20));
    host.tick(now + 64);
    expect(seen.map((s) => s.pressed.A)).toEqual([false, true, false, false]);
    expect(seen.map((s) => s.buttons.A)).toEqual([false, true, true, false]);
    host.destroy();
  });

  it.each([true, false])('keeps a touch that is shorter than a frame (polls itself: %s)', (own) => {
    const seen: InputSnapshot[] = [];
    const { host, input, now } = setup(
      {
        draw: () => [{ id: 'down', box: { x: 0, y: 0, w: 60, h: 60 } }],
        input: (s) => void seen.push(s),
      },
      own,
    );
    const frame = (n: number): void => {
      if (!own) host.feed(input.poll(0));
      host.tick(now + n * 16);
    };
    frame(1);
    host.canvas.dispatchEvent(point('pointerdown', 20, 20));
    host.canvas.dispatchEvent(point('pointerup', 20, 20));
    // a fast display may show a picture before the game reads its input
    if (!own) host.tick(now + 20);
    frame(2);
    frame(3);
    expect(seen.map((s) => s.y)).toEqual([0, 1, 0]);
    host.destroy();
  });

  it('hands other touches to the screen and says its words', () => {
    const tap = vi.fn();
    const { host, now } = setup({
      draw: () => [{ id: 'team:ghouls', box: { x: 0, y: 0, w: 60, h: 60 } }],
      tap,
      words: () => 'Pick your team',
      facts: () => 'Reapers 7, Ghouls 3.',
    });
    host.tick(now + 16);
    host.canvas.dispatchEvent(point('pointerdown', 5, 5));
    expect(tap).toHaveBeenCalledExactlyOnceWith('team:ghouls');
    expect(host.live.root.querySelector('[role="status"]')!.textContent).toBe('Pick your team');
    const score = host.live.root.querySelector('[data-testid="ui16-score"]')!;
    expect(score.textContent).toBe('Reapers 7, Ghouls 3.');
    expect(score.closest('[aria-live]'), 'the clock must not be read out every second').toBeNull();
    host.destroy();
  });

  it('leaves the input alone when the game polls it itself', () => {
    const got = vi.fn();
    const { host, input, now } = setup({ draw: () => [], input: got }, false);
    input.setTouch(0, 'A', true);
    host.tick(now + 16);
    expect(got).not.toHaveBeenCalled();
    const snap = input.poll(0);
    expect(snap.pressed.A).toBe(true);
    host.feed(snap);
    expect(got).toHaveBeenCalledExactlyOnceWith(snap, expect.any(Number));
    host.destroy();
  });
});
