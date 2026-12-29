import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { InputManager, emptySnapshot, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import { UiHost, type Screen } from './host';
import { testArt } from './testKit';
import type { Hot } from './ui';

let art: Art;
beforeAll(() => {
  art = testArt();
});

afterEach(() => {
  vi.restoreAllMocks();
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
    expect(parent.childElementCount).toBe(4);
    for (const { style } of [host.canvas, host.glass]) {
      expect(style.position).toBe('fixed');
      expect(parseFloat(style.width)).toBeGreaterThanOrEqual(window.innerWidth);
      expect(parseFloat(style.height)).toBeGreaterThanOrEqual(window.innerHeight);
    }
    expect([host.canvas.width, host.canvas.height]).toEqual([host.grid.w, host.grid.h]);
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
    host.glass.dispatchEvent(point('pointerdown', 20, 20));
    host.tick(now + 32);
    host.tick(now + 48);
    host.glass.dispatchEvent(point('pointerup', 20, 20));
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
    host.glass.dispatchEvent(point('pointerdown', 20, 20));
    host.glass.dispatchEvent(point('pointerup', 20, 20));
    // a fast display may show a picture before the game reads its input
    if (!own) host.tick(now + 20);
    frame(2);
    frame(3);
    expect(seen.map((s) => s.y).join('')).toMatch(/^0+10$/);
    host.destroy();
  });

  it('hands other touches to the screen and says its words', () => {
    const tap = vi.fn();
    const { host, now } = setup({
      draw: () => [spot('team:ghouls')],
      tap,
      words: () => 'Pick your team',
      news: () => 'Ghouls it is.',
      facts: () => 'Reapers 7, Ghouls 3.',
    });
    host.tick(now + 16);
    host.glass.dispatchEvent(point('pointerdown', 5, 5));
    expect(tap).toHaveBeenCalledExactlyOnceWith('team:ghouls');
    expect(host.live.root.querySelector('[role="status"]')!.textContent).toBe('Pick your team');
    const news = host.live.root.querySelector('[data-testid="ui16-news"]')!;
    expect(news.textContent).toBe('Ghouls it is.');
    const score = host.live.root.querySelector('[data-testid="ui16-score"]')!;
    expect(score.textContent).toBe('Reapers 7, Ghouls 3.');
    expect(score.closest('[aria-live]'), 'the clock must not be read out every second').toBeNull();
    host.destroy();
  });

  it('leaves the input alone when the game polls it itself', () => {
    const got = vi.fn();
    const { host, input, now } = setup({ draw: () => [], input: got }, false);
    host.tick(now + 16);
    expect(got.mock.calls, 'nothing yet').toEqual([[emptySnapshot(), expect.any(Number)]]);
    input.setTouch(0, 'A', true);
    host.tick(now + 32);
    const snap = input.poll(0);
    expect(snap.pressed.A).toBe(true);
    host.feed(snap);
    expect(got.mock.calls.slice(1)).toEqual([[snap, expect.any(Number)]]);
    host.destroy();
  });

  it('tells a screen how long it has been open, and how long ago the last picture was', () => {
    const clock = vi.spyOn(window.performance, 'now').mockReturnValue(1000);
    const times: number[][] = [];
    const fed = vi.fn();
    const screen: Screen = { draw: (_, t, dt) => (times.push([t, dt]), []), input: fed };
    const { host } = setup(screen, false);
    host.tick(990);
    host.tick(1016);
    host.feed(emptySnapshot());
    expect(fed).toHaveBeenLastCalledWith(expect.anything(), 0.016);
    expect(host.opened, 'for a page that shows a screen at a certain second').toBe(1000);
    // after a long pause of the browser nothing jumps
    host.tick(3016);
    clock.mockReturnValue(5000);
    host.show(screen);
    host.tick(5032);
    expect(times).toEqual([
      [0, 0],
      [0.016, 0.026],
      [2.016, 0.1],
      [0.032, 0.032],
    ]);
    host.destroy();
  });

  it('starts every picture empty, and has none before there is a screen', () => {
    const parent = document.createElement('div');
    const host = new UiHost({ parent, input: new InputManager(), art });
    expect(() => host.tick(16)).not.toThrow();
    const seen: number[] = [];
    host.show({
      draw: ({ s }) => {
        seen.push(s.get(3, 3));
        s.rect(0, 0, 9, 9, 0xffffffff);
        return [];
      },
    });
    host.tick(32);
    host.tick(48);
    expect(seen).toEqual([0, 0]);
    host.destroy();
  });

  it.each([true, false])('passes on whether the player wants less motion: %s', (less) => {
    const { matchMedia } = window;
    const answer = (query: string) => ({ matches: less && query.includes('reduced-motion') });
    Object.assign(window, { matchMedia: answer });
    const calm: boolean[] = [];
    const { host, now } = setup({ draw: (ui) => (calm.push(ui.calm), []) });
    host.tick(now + 16);
    expect(calm).toEqual([less]);
    Object.assign(window, { matchMedia });
    host.destroy();
  });

  it('is for the player it was made for', () => {
    const seen: InputSnapshot[] = [];
    const input = new InputManager();
    const parent = document.createElement('div');
    const host = new UiHost({ parent, input, art, player: 1 });
    expect(host.devices.hands.player).toBe(1);
    host.show({ draw: () => [spot('B')], input: (s) => void seen.push(s) });
    input.setKey('KeyJ', true);
    host.tick(16);
    input.setKey('KeyZ', true);
    host.glass.dispatchEvent(point('pointerdown', 20, 20));
    host.tick(32);
    expect(seen.map((s) => [s.pressed.A, s.pressed.B])).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(input.poll(0).buttons.B, 'a touch on this screen is his').toBe(false);
    host.destroy();
  });

  it('takes the main button of a mouse only, and leaves the focus of the page alone', () => {
    const { host, input, now } = setup({ draw: () => [spot('A')] }, false);
    host.tick(now + 16);
    const right = Object.assign(point('pointerdown', 20, 20), { button: 2 });
    const beside = point('pointerdown', 500, 400);
    for (const e of [right, beside]) {
      host.glass.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(false);
      expect(input.poll(0).buttons.A).toBe(false);
    }
    const left = point('pointerdown', 20, 20);
    host.glass.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(true);
    expect(input.poll(0).buttons.A).toBe(true);
    host.destroy();
  });

  it.each([
    ['the window is left', () => window.dispatchEvent(new Event('blur'))],
    ['the system takes the touch', (h) => h.glass.dispatchEvent(point('pointercancel', 20, 20))],
    ['another screen opens', (h) => h.show({ draw: () => [] })],
    ['the other player takes over', (h) => h.handTo(1)],
    ['the interface is removed', (h) => h.destroy()],
  ] as readonly [string, (h: UiHost) => void][])('lets go of a button when %s', (_, happens) => {
    const { host, input, now } = setup({ draw: () => [spot('A')] }, false);
    host.tick(now + 16);
    host.glass.dispatchEvent(point('pointerdown', 20, 20));
    const held = input.poll(0);
    expect(held.buttons.A).toBe(true);
    host.feed(held);
    happens(host);
    expect(input.poll(0).buttons.A).toBe(false);
    host.glass.dispatchEvent(point('pointerup', 20, 20));
    expect(input.poll(0).buttons.A).toBe(false);
    host.destroy();
  });

  it('is deaf once it was removed', () => {
    const { host } = setup({ draw: () => [] });
    const { grid } = host;
    host.destroy();
    const { innerWidth } = window;
    Object.assign(window, { innerWidth: 500 });
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
    expect(host.grid).toBe(grid);
    expect(host.devices.hands.device).toBe('keys');
    Object.assign(window, { innerWidth });
  });

  it('leaves no press on the page behind it when the finger that has closed it lifts', () => {
    const behind = document.createElement('button');
    const pressed = vi.fn();
    behind.addEventListener('click', pressed);
    document.body.append(behind);
    const close = (lift: boolean): void => {
      const { host, now } = setup({ draw: () => [spot('A')] }, false);
      host.tick(now + 16);
      host.glass.dispatchEvent(point('pointerdown', 20, 20));
      host.show({ draw: () => [] });
      if (lift) host.glass.dispatchEvent(point('pointerup', 20, 20));
      host.destroy();
    };
    close(false);
    behind.click();
    expect(pressed, 'the finger was still down').not.toHaveBeenCalled();
    behind.click();
    expect(pressed, 'the next one is meant').toHaveBeenCalledTimes(1);
    close(false);
    window.dispatchEvent(new Event('pointerdown'));
    behind.click();
    expect(pressed, 'a new finger').toHaveBeenCalledTimes(2);
    close(true);
    behind.click();
    expect(pressed, 'nothing was down').toHaveBeenCalledTimes(3);
    behind.remove();
  });

  it('does not draw a screen whose input has just opened another one', () => {
    const [old, next] = [vi.fn(() => []), vi.fn(() => [])];
    const { host, now } = setup({ draw: old, input: () => host.show({ draw: next }) });
    host.tick(now + 16);
    expect(old).not.toHaveBeenCalled();
    host.tick(now + 32);
    expect(next).toHaveBeenCalledTimes(1);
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
    host.glass.dispatchEvent(point('pointerdown', 20, 20));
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

  it.each(['polls itself', 'is fed, then draws', 'draws, then is fed'])(
    'opens a screen with clean hands: no press and no push from the one before (%s)',
    (how) => {
      const seen: InputSnapshot[] = [];
      const { host, input, now } = setup({ draw: () => [spot('A')] }, how === 'polls itself');
      const frame = (at: number): void => {
        if (how.startsWith('is fed')) host.feed(input.poll(0));
        host.tick(at);
        if (how.startsWith('draws')) host.feed(input.poll(0));
      };
      input.setKey('KeyD', true);
      frame(now + 16);
      // the finger comes down after the last look at the input, and the screen changes before the next
      host.glass.dispatchEvent(point('pointerdown', 20, 20));
      input.setKey('KeyK', true);
      host.show({ draw: () => [], input: (s) => void seen.push(s) });
      const later = performance.now();
      frame(later + 16);
      expect(seen[0]!.pressed).toMatchObject({ A: false, B: false });
      expect(seen[0]!.x, 'D is still down from the old screen').toBe(0);
      input.setKey('KeyD', false);
      frame(later + 32);
      input.setKey('KeyD', true);
      frame(later + 48);
      expect(seen.map((s) => s.x).join('')).toMatch(/^0+1$/);
      host.destroy();
    },
  );

  it('tells a screen nothing before its first picture, not even the press that opened it', () => {
    const seen: InputSnapshot[] = [];
    const { host, input, now } = setup({ draw: () => [] }, false);
    host.tick(now + 16);
    // the game opens a screen for START, hands on the snapshot it has used, and looks once more
    input.setKey('KeyP', true);
    const used = input.poll(0);
    expect(used.pressed.START).toBe(true);
    host.show({ draw: () => [], input: (s) => void seen.push(s) });
    host.feed(used);
    input.setKey('KeyJ', true);
    input.setKey('KeyS', true);
    host.feed(input.poll(0));
    host.tick(now + 32);
    // from here on a press counts, and a push that begins now
    input.setKey('KeyK', true);
    host.feed(input.poll(0));
    input.setKey('KeyS', false);
    host.feed(input.poll(0));
    input.setKey('KeyS', true);
    host.feed(input.poll(0));
    const told = seen.map(({ pressed, y }) => [
      ...(['A', 'B', 'START'] as const).filter((b) => pressed[b]),
      ...(y ? ['down'] : []),
    ]);
    expect(told.flat()).toEqual(['B', 'down']);
    host.destroy();
  });
});
