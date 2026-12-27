import { beforeAll, describe, expect, it, vi } from 'vitest';
import { InputManager, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import { UiHost, type Screen } from './host';
import { testArt } from './testKit';
import type { Hot } from './ui';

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
  const spot = (id: string): Hot => {
    const box = { x: 0, y: 0, w: 60, h: 60 };
    return { id, seen: box, box };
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
      draw: () => [spot('A')],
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
        draw: () => [spot('down')],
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
      draw: () => [spot('team:ghouls')],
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

  it('drops the targets of a screen the moment another one opens', () => {
    const old = vi.fn();
    const next = vi.fn();
    const { host, now } = setup({ draw: () => [spot('team:ghouls'), spot('A')], tap: old });
    host.tick(now + 16);
    expect(host.hots).toHaveLength(2);
    host.show({ draw: () => [], tap: next, input: next });
    expect(host.hots).toEqual([]);
    host.canvas.dispatchEvent(point('pointerdown', 20, 20));
    expect(old).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    host.destroy();
  });

  it('takes the score with it when the match gives way to the title', () => {
    const { host, now } = setup({
      draw: () => [spot('START')],
      words: () => 'Call a play.',
      facts: () => 'Reapers 7, Ghouls 3.',
      actions: () => 'P key: pause.',
    });
    host.tick(now + 16);
    expect(host.live.root.textContent).toContain('Reapers 7, Ghouls 3.');
    host.show({ draw: () => [], words: () => 'Press Start.' });
    expect(host.live.root.textContent).toBe('');
    host.tick(now + 32);
    expect(host.live.root.textContent).toBe('Press Start.');
    host.destroy();
  });

  it('leaves nothing behind when a screen ends while it is being drawn', () => {
    // the last banner of a match ends, and what follows it opens the result
    const next: Screen = { draw: () => [], words: () => 'Final score.' };
    const { host, now } = setup({
      draw: () => {
        host.show(next);
        return [spot('A')];
      },
      words: () => 'Call a play.',
      facts: () => 'Reapers 7, Ghouls 3.',
      actions: () => 'J key: choose.',
      news: () => 'Ghoul Gas is used.',
    });
    host.tick(now + 16);
    expect(host.hots).toEqual([]);
    expect(host.live.root.textContent).toBe('');
    host.tick(performance.now() + 32);
    expect(host.live.root.textContent).toBe('Final score.');
    host.destroy();
  });

  it('forgets the targets when the window changes its size, until the next picture', () => {
    const { host, now } = setup({ draw: () => [spot('A')] });
    host.tick(now + 16);
    expect(host.hots).toHaveLength(1);
    const old = window.innerWidth;
    Object.assign(window, { innerWidth: 500 });
    window.dispatchEvent(new Event('resize'));
    expect(host.hots).toEqual([]);
    host.tick(now + 32);
    expect(host.hots).toHaveLength(1);
    Object.assign(window, { innerWidth: old });
    host.destroy();
  });

  it('survives a window without any size', () => {
    const { innerWidth, innerHeight } = window;
    Object.assign(window, { innerWidth: 0, innerHeight: 0 });
    const { host, now } = setup({ draw: (ui) => (ui.s.rect(0, 0, 9, 9, 1), []) });
    expect(() => host.tick(now + 16)).not.toThrow();
    expect(host.grid.w).toBeGreaterThan(0);
    Object.assign(window, { innerWidth, innerHeight });
    host.destroy();
  });

  it('opens a screen with clean hands: no press and no push from the one before', () => {
    const seen: InputSnapshot[] = [];
    const { host, input, now } = setup({ draw: () => [spot('A')] });
    input.setKey('KeyD', true);
    host.tick(now + 16);
    // the finger comes down after the last look at the input, and the screen changes before the next
    host.canvas.dispatchEvent(point('pointerdown', 20, 20));
    input.setKey('KeyK', true);
    host.show({ draw: () => [], input: (s) => void seen.push(s) });
    const later = performance.now();
    host.tick(later + 16);
    expect(seen[0]!.pressed).toMatchObject({ A: false, B: false });
    expect(seen[0]!.x, 'D is still down from the old screen').toBe(0);
    input.setKey('KeyD', false);
    host.tick(later + 32);
    input.setKey('KeyD', true);
    host.tick(later + 48);
    expect(seen.map((s) => s.x)).toEqual([0, 0, 1]);
    host.destroy();
  });
});
