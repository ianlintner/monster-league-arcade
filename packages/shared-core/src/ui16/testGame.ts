/**
 * A game around the interface, for tests. It reads the input itself, in all the ways our games do:
 * before or after a picture is drawn, and in every frame or only 60 times a second on a display that
 * is faster than that.
 */
import { vi } from 'vitest';
import {
  InputManager,
  type ArcadeButton,
  type InputSnapshot,
  type PlayerIndex,
} from '../input/InputManager';
import type { Art } from './art';
import { UiHost } from './host';

export const ORDERS = [
  'is fed, then draws',
  'draws, then is fed',
  'reads, draws, then is fed',
] as const;
export type Order = (typeof ORDERS)[number];
/** Every order with a display of 60, 120 and 240 pictures a second: frames from one look to the next. */
export type Loop = readonly [order: Order, every: number];
export const LOOPS: readonly Loop[] = ORDERS.flatMap((order) =>
  [1, 2, 4].map((every) => [order, every] as const),
);

export const DEVICES = ['key', 'pad', 'finger'] as const;
export type By = (typeof DEVICES)[number];

const BUTTONS = ['A', 'B', 'C', 'START'] as const satisfies readonly ArcadeButton[];
const NONE = { A: false, B: false, C: false, START: false };
const KEYS = { A: 'KeyJ', B: 'KeyK', C: 'KeyL', START: 'KeyP' };
const PAD = { A: 0, B: 1, C: 2, START: 9 };

export class Game {
  readonly input = new InputManager();
  readonly host: UiHost;
  /** Every press the game itself has got. */
  readonly got: ArcadeButton[] = [];
  player: PlayerIndex = 0;
  now = 0;
  private frames = 0;
  private snap: InputSnapshot | null = null;
  private readonly pad = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));

  constructor(
    art: Art,
    private readonly order: Order = ORDERS[0],
    private readonly every = 1,
  ) {
    vi.spyOn(performance, 'now').mockImplementation(() => this.now);
    const pads = (): unknown[] => [{ id: 'pad', buttons: this.pad, axes: [0, 0] }, null];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: pads });
    const parent = document.createElement('div');
    this.host = new UiHost({ parent, input: this.input, art, poll: false });
  }

  end(): void {
    this.host.destroy();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  }

  /** Between two looks a game keeps what is held, without the presses, as football does. */
  private read(): InputSnapshot {
    if (this.snap && this.frames++ % this.every)
      return (this.snap = { ...this.snap, pressed: { ...NONE } });
    this.snap = this.input.poll(this.player);
    for (const b of BUTTONS) if (this.snap.pressed[b]) this.got.push(b);
    return this.snap;
  }

  frame(times = 1): void {
    for (let n = 0; n < times; n++) {
      this.now += 1000 / 60;
      if (this.order === 'draws, then is fed') this.host.tick(this.now);
      const snap = this.read();
      if (this.order === 'reads, draws, then is fed') this.host.tick(this.now);
      this.host.feed(snap);
      if (this.order === 'is fed, then draws') this.host.tick(this.now);
    }
  }

  /** What the last picture says in hidden text. */
  get words(): string {
    return this.host.live.root.textContent ?? '';
  }

  /** The middle of something that can be touched right now. */
  finger(id: string, type: 'pointerdown' | 'pointerup' = 'pointerdown'): void {
    const seen = this.host.hots.find((h) => h.id === id)?.seen;
    if (!seen) throw new Error(`there is no ${id} to touch`);
    const { css } = this.host.grid;
    const at = {
      clientX: (seen.x + seen.w / 2) * css,
      clientY: (seen.y + seen.h / 2) * css,
      pointerId: 1,
      button: 0,
      pointerType: 'touch',
    };
    this.host.canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), at));
  }

  /** A short press: down and up again before anybody looks. */
  press(by: By, button: (typeof BUTTONS)[number]): void {
    if (by === 'key') {
      this.input.setKey(KEYS[button], true);
      this.input.setKey(KEYS[button], false);
    } else if (by === 'pad') {
      // the browser is asked about pads in every frame
      const state = this.pad[PAD[button]]!;
      state.pressed = true;
      this.input.sampleGamepads();
      state.pressed = false;
      this.input.sampleGamepads();
    } else {
      this.finger(button);
      this.finger(button, 'pointerup');
    }
  }

  /** Push a direction key down, or let it go. */
  push(key: 'KeyW' | 'KeyA' | 'KeyS' | 'KeyD', down: boolean): void {
    this.input.setKey(key, down);
  }
}
