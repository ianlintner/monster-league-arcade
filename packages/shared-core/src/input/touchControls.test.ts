import { beforeEach, describe, expect, it } from 'vitest';
import { InputManager, emptySnapshot } from './InputManager';
import { mountTouchControls, unmountTouchControls } from './touchControls';

function pointerEvent(type: string, clientX = 0, clientY = 0): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  return event;
}

function button(control: string): HTMLButtonElement {
  const found = document.querySelector(`[data-testid="touch-${control}"]`);
  if (!found) throw new Error(`missing touch-${control}`);
  return found as HTMLButtonElement;
}

function dpadOf(root: HTMLElement): HTMLElement {
  const dpad = root.querySelector('.gsn-touch-controls__dpad');
  if (!dpad) throw new Error('missing d-pad');
  return dpad as HTMLElement;
}

describe('mountTouchControls', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.body.classList.remove('gsn-touch-ready');
  });

  it('mounts an accessible d-pad + A/B/C/START wired to the shared manager', () => {
    const input = new InputManager();
    const root = mountTouchControls({ input });

    expect(root.getAttribute('role')).toBe('group');
    expect(document.querySelectorAll('.gsn-touch-btn')).toHaveLength(8);
    for (const control of ['up', 'down', 'left', 'right', 'A', 'B', 'C', 'START']) {
      const el = button(control);
      expect(el.getAttribute('aria-label')).toBeTruthy();
      // The card asks for ≥44px hit targets; the CSS enforces this.
      expect(el.dataset.control).toBe(control);
    }

    const a = button('A');
    a.dispatchEvent(pointerEvent('pointerdown'));
    expect(a.classList.contains('is-pressed')).toBe(true);
    expect(input.poll(0).pressed.A).toBe(true); // edge latches exactly once
    expect(input.poll(0).buttons.A).toBe(true); // still held
    a.dispatchEvent(pointerEvent('pointerup'));
    expect(a.classList.contains('is-pressed')).toBe(false);
    expect(input.poll(0).buttons.A).toBe(false);
  });

  it('releases on cancel/leave and maps the d-pad before a pre-snap tap', () => {
    const input = new InputManager();
    const root = mountTouchControls({ input });

    const right = button('right');
    right.dispatchEvent(pointerEvent('pointerdown'));
    expect(input.poll(0).x).toBe(1);
    // During a slide the cluster keeps the direction held until pointerup —
    // a button's pointerleave alone must not drop input in the cross's gaps.
    right.dispatchEvent(pointerEvent('pointerleave'));
    expect(input.poll(0).x).toBe(1);
    dpadOf(root).dispatchEvent(pointerEvent('pointerup'));
    expect(input.poll(0).x).toBe(0);

    const c = button('C');
    c.dispatchEvent(pointerEvent('pointerdown'));
    expect(input.poll(0).pressed.C).toBe(true);
    c.dispatchEvent(pointerEvent('pointercancel'));
    expect(input.poll(0).buttons.C).toBe(false);
  });

  it('activates the overlay on a hybrid device only after a real touch', () => {
    const input = new InputManager();
    mountTouchControls({ input });
    document.body.classList.remove('gsn-touch-ready');
    window.dispatchEvent(new Event('touchstart'));
    expect(document.body.classList.contains('gsn-touch-ready')).toBe(true);
  });

  it('gives the face buttons compact contextual hint labels', () => {
    mountTouchControls({ input: new InputManager() });
    for (const [control, hint] of [
      ['A', 'ACT'],
      ['B', 'SW'],
      ['C', 'GO'],
    ] as const) {
      const el = button(control);
      expect(el.getAttribute('data-hint')).toBe(hint);
      expect(el.querySelector('.gsn-touch-btn__hint')?.textContent).toBe(hint);
    }
  });

  it('slides the d-pad across gaps and holds diagonals without dropping input', () => {
    const input = new InputManager();
    const root = mountTouchControls({ input });
    const dpad = root.querySelector('.gsn-touch-controls__dpad') as HTMLElement;
    // jsdom has no layout: stub the cross's 3x3 square at (0,0), 48px cells.
    dpad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 144, height: 144 }) as DOMRect;

    const up = button('up');
    up.dispatchEvent(pointerEvent('pointerdown', 72, 24));
    expect(input.poll(0).y).toBe(-1);

    // Slide into the top-right diagonal (gap-crossing pointermove on the cluster).
    dpad.dispatchEvent(pointerEvent('pointermove', 120, 24));
    let state = input.poll(0);
    // InputManager normalises diagonals to unit length (≈0.707 per axis).
    expect(state.x).toBeCloseTo(Math.SQRT1_2);
    expect(state.y).toBeCloseTo(-Math.SQRT1_2);

    // Slide down to the right edge: up released, right held.
    dpad.dispatchEvent(pointerEvent('pointermove', 120, 72));
    state = input.poll(0);
    expect(state.x).toBe(1);
    expect(state.y).toBe(0);

    // Slide into the centre dead zone: no direction held.
    dpad.dispatchEvent(pointerEvent('pointermove', 72, 72));
    state = input.poll(0);
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);

    // A plain tap (no slide) must clear the latched direction on lift: the
    // button's pointerup is ignored during the slide, so the cluster owns it.
    up.dispatchEvent(pointerEvent('pointerup', 72, 24));
    state = input.poll(0);
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);
    expect(up.classList.contains('is-pressed')).toBe(false);

    // And with a fresh press, releasing the cluster clears every direction —
    // including the one latched by `press` before the cluster pointerdown.
    button('down').dispatchEvent(pointerEvent('pointerdown', 72, 120));
    expect(input.poll(0).y).toBe(1);
    button('down').dispatchEvent(pointerEvent('pointerup', 72, 120));
    dpad.dispatchEvent(pointerEvent('pointerup'));
    state = input.poll(0);
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);
    expect(button('down').classList.contains('is-pressed')).toBe(false);
  });

  it('clears every held control on window blur', () => {
    const input = new InputManager();
    mountTouchControls({ input });
    button('C').dispatchEvent(pointerEvent('pointerdown'));
    button('up').dispatchEvent(pointerEvent('pointerdown'));
    expect(input.poll(0).buttons.C).toBe(true);
    expect(input.poll(0).y).toBe(-1);

    window.dispatchEvent(new Event('blur'));
    const state = input.poll(0);
    expect(state.buttons.C).toBe(false);
    expect(state.buttons.A).toBe(false);
    expect(state.buttons.B).toBe(false);
    expect(state.y).toBe(0);
    expect(state.x).toBe(0);
    expect(button('C').classList.contains('is-pressed')).toBe(false);
    expect(button('up').classList.contains('is-pressed')).toBe(false);
  });

  it('clears held controls when the document becomes hidden', () => {
    const input = new InputManager();
    mountTouchControls({ input });
    button('A').dispatchEvent(pointerEvent('pointerdown'));
    expect(input.poll(0).buttons.A).toBe(true);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(input.poll(0).buttons.A).toBe(false);
    expect(button('A').classList.contains('is-pressed')).toBe(false);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });
});

describe('unmountTouchControls', () => {
  /** Its window is a stand-in: the pads of the tests above still listen to the real one. */
  function mounted() {
    document.body.replaceChildren();
    document.body.classList.remove('gsn-touch-ready');
    const win = document.createElement('i') as unknown as Window;
    const input = new InputManager();
    return { win, input, root: mountTouchControls({ input, win }) };
  }
  const ready = (): boolean => document.body.classList.contains('gsn-touch-ready');

  it('lets go of every button and gives the page its room back', () => {
    const { win, input, root } = mounted();
    win.dispatchEvent(new Event('touchstart'));
    expect(ready()).toBe(true);
    for (const held of ['left', 'C']) button(held).dispatchEvent(pointerEvent('pointerdown'));
    expect(input.poll(0)).toMatchObject({ x: -1, buttons: { C: true } });

    unmountTouchControls(root);
    // The fingers are still on the glass, but there is nothing under them any more.
    expect(input.poll(0)).toMatchObject(emptySnapshot());
    expect(document.querySelectorAll('.gsn-touch-btn')).toHaveLength(0);
    expect(ready()).toBe(false);
  });

  it('is over for good: no later touch brings it back, and it lets go of nothing else', () => {
    const { win, input, root } = mounted();
    unmountTouchControls(root);
    win.dispatchEvent(new Event('touchstart'));
    expect(ready()).toBe(false);
    // The page has other controls on the same manager by now.
    input.setTouch(0, 'A', true);
    win.dispatchEvent(new Event('blur'));
    expect(input.poll(0).buttons.A).toBe(true);
  });
});
