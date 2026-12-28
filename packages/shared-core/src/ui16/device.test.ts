/** The badges name the buttons of the player whose screen it is, on the device he pressed last. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager, KEY_MAPS, type InputSnapshot, type KeyMap } from '../input/InputManager';
import { DeviceWatch, badgeFor, buttonName, directionKey, keyName, padBrand } from './device';
import { UiHost } from './host';
import { KEYS, TOUCH, testArt } from './testKit';

interface FakePad {
  id: string;
  buttons: { pressed: boolean }[];
  axes: number[];
}
const newPad = (id = 'Xbox pad'): FakePad => ({
  id,
  buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
  axes: [0, 0, 0, 0],
});
let pads: (FakePad | null)[] = [];
beforeEach(() => {
  pads = [];
  Object.defineProperty(window.navigator, 'getGamepads', {
    configurable: true,
    value: () => pads,
  });
});
afterEach(() => {
  Reflect.deleteProperty(window.navigator, 'getGamepads');
});

const key = (code: string, repeat = false): void =>
  void window.dispatchEvent(Object.assign(new Event('keydown'), { code, repeat }));
const touch = (): void =>
  void window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));

function watching(maps?: ConstructorParameters<typeof DeviceWatch>[0]): DeviceWatch {
  const watch = new DeviceWatch(maps);
  watch.attach(window);
  return watch;
}

describe('names', () => {
  const words = (hands: typeof KEYS): string[] =>
    (['A', 'B', 'C', 'START'] as const).map((b) => badgeFor(b, hands).label);

  it('are those of keys, pad buttons and touch', () => {
    expect(words(KEYS)).toEqual(['J', 'K', 'L', 'P']);
    expect(words({ ...KEYS, player: 1 })).toEqual(['Z', 'X', 'C', 'ENTER']);
    expect(words({ ...KEYS, device: 'pad', brand: 'xbox' })).toEqual(['A', 'B', 'X', 'START']);
    expect(words({ ...KEYS, device: 'pad', brand: 'nintendo' })).toEqual(['B', 'A', 'Y', 'START']);
    const sony = { ...KEYS, device: 'pad', brand: 'playstation' } as const;
    expect(words(sony)).toEqual(['CROSS', 'CIRCLE', 'SQUARE', 'OPTIONS']);
    expect(words(TOUCH)).toEqual(['A', 'B', 'C', 'START']);
    expect(badgeFor('A', sony).sign).toBe('cross');
    expect(badgeFor('START', { ...TOUCH, brand: 'playstation' }).label).toBe('START');
    expect(buttonName('C', KEYS)).toBe('L key');
    expect(buttonName('A', TOUCH)).toBe('Tap A');
    expect(directionKey('right', { ...KEYS, player: 1 }).label).toBe('→');
  });

  it('come from the keys the game really uses', () => {
    // as hockey has them: its own keys first, and no Start for the second player
    const own: KeyMap = {
      ...KEY_MAPS[0],
      B: ['KeyE', 'KeyK'],
      C: ['ShiftLeft', 'KeyL'],
      START: [],
    };
    const hands = { ...KEYS, keys: own };
    expect(words(hands)).toEqual(['J', 'E', 'SHIFT', 'P']);
    expect(buttonName('C', hands)).toBe('SHIFT key');
    expect(directionKey('up', { ...KEYS, keys: { ...own, up: ['ArrowUp'] } }).label).toBe('↑');
    expect(['Digit7', 'ControlRight', 'Numpad4', 'Tab', 'Escape'].map(keyName)).toEqual([
      '7',
      'CONTROL',
      '4',
      'TAB',
      'ESC',
    ]);
  });

  it('knows a pad by its id', () => {
    expect(padBrand('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
    expect(padBrand('DualSense Wireless Controller (Vendor: 054c Product: 0ce6)')).toBe(
      'playstation',
    );
    expect(padBrand('Pro Controller (Vendor: 057e Product: 2009)')).toBe('nintendo');
    expect(padBrand('Generic USB Joystick')).toBe('other');
  });
});

describe('the device in use', () => {
  it('is the one that was pressed last', () => {
    const watch = watching();
    const changed = vi.fn();
    watch.onChange = changed;
    touch();
    expect(watch.hands.device).toBe('touch');
    key('KeyQ');
    expect(watch.hands.device, 'a key the game does not use').toBe('touch');
    key('KeyJ');
    expect(watch.hands.device).toBe('keys');
    pads = [newPad()];
    watch.sample();
    expect(watch.hands.device, 'a pad lying on the table').toBe('keys');
    pads[0]!.buttons[0]!.pressed = true;
    watch.sample();
    expect(watch.hands).toMatchObject({ device: 'pad', brand: 'xbox' });
    expect(changed).toHaveBeenCalledTimes(3);
    watch.detach();
    key('KeyJ');
    expect(watch.hands.device, 'nobody is watching any more').toBe('pad');
  });

  it('is told only when it changes', () => {
    const watch = watching();
    const changed = vi.fn();
    watch.onChange = changed;
    for (const press of [() => key('KeyJ'), () => key('KeyK'), touch, touch]) press();
    watch.follow(0);
    expect(changed).toHaveBeenCalledTimes(1);
    watch.detach();
  });

  it('is touch from the start on a phone, for both players', () => {
    const { matchMedia } = window;
    Object.assign(window, { matchMedia: (q: string) => ({ matches: q === '(pointer: coarse)' }) });
    const watch = watching();
    expect(watch.hands.device).toBe('touch');
    watch.follow(1);
    expect(watch.hands.device).toBe('touch');
    Object.assign(window, { matchMedia });
    watch.detach();
  });

  it('can be named before anything was pressed', () => {
    const watch = watching();
    watch.hands = { device: 'pad', brand: 'nintendo', player: 1 };
    expect(watch.hands).toMatchObject({ device: 'pad', brand: 'nintendo', player: 1 });
    watch.follow(0);
    expect(watch.hands).toMatchObject({ device: 'keys', player: 0 });
    watch.detach();
  });

  it('is looked for in every frame', () => {
    const [pad] = (pads = [newPad('DualSense Wireless Controller')]);
    const parent = document.createElement('div');
    const host = new UiHost({ parent, input: new InputManager(), art: testArt() });
    host.show({ draw: () => [] });
    pad!.buttons[0]!.pressed = true;
    host.tick(16);
    expect(host.devices.hands).toMatchObject({ device: 'pad', brand: 'playstation' });
    host.destroy();
  });

  it.each([
    ['a key', () => key('KeyJ'), 'keys'],
    ['a touch', touch, 'touch'],
  ] as const)('stays with %s while an older pad button is still held', (_, press, device) => {
    const watch = watching();
    const [pad] = (pads = [newPad()]);
    pad!.buttons[2]!.pressed = true;
    pad!.axes = [0, 0.9];
    watch.sample();
    expect(watch.hands.device).toBe('pad');
    press();
    for (let n = 0; n < 5; n++) watch.sample();
    expect(watch.hands.device).toBe(device);
    // letting go is no press either
    pad!.buttons[2]!.pressed = false;
    pad!.axes = [0, 0];
    watch.sample();
    expect(watch.hands.device).toBe(device);
    pad!.buttons[2]!.pressed = true;
    watch.sample();
    expect(watch.hands.device, 'pressed anew').toBe('pad');
    watch.detach();
  });

  it('stays with the pad while an older key is still held and repeats', () => {
    const watch = watching();
    const [pad] = (pads = [newPad()]);
    key('KeyD');
    pad!.buttons[0]!.pressed = true;
    watch.sample();
    key('KeyD', true);
    expect(watch.hands.device).toBe('pad');
    watch.detach();
  });

  it('counts a push of the stick once, however much the thumb trembles', () => {
    const watch = watching();
    const [pad] = (pads = [newPad()]);
    pad!.axes = [0.2, 0];
    watch.sample();
    expect(watch.hands.device, 'a stick that does not rest in the middle').toBe('keys');
    pad!.axes = [0.6, 0];
    watch.sample();
    expect(watch.hands.device).toBe('pad');
    key('KeyJ');
    for (const x of [0.45, 0.6, 0.4, 0.9]) {
      pad!.axes = [x, 0];
      watch.sample();
    }
    expect(watch.hands.device).toBe('keys');
    pad!.axes = [-0.7, 0];
    watch.sample();
    expect(watch.hands.device, 'the other way').toBe('pad');
    watch.detach();
  });

  it('does not begin with a button that was down before anybody looked', () => {
    const [pad] = (pads = [newPad()]);
    pad!.buttons[0]!.pressed = true;
    const watch = watching();
    watch.sample();
    expect(watch.hands.device).toBe('keys');
    watch.detach();
  });

  it('is a pad the browser shows only from its first press on', () => {
    const watch = watching();
    watch.sample();
    pads = [newPad('DualSense Wireless Controller')];
    pads[0]!.buttons[9]!.pressed = true;
    watch.sample();
    expect(watch.hands).toMatchObject({ device: 'pad', brand: 'playstation' });
    watch.detach();
  });
});

describe('two players', () => {
  it("never see each other's buttons", () => {
    const watch = watching();
    pads = [null, newPad()];
    pads[1]!.buttons[0]!.pressed = true;
    watch.sample();
    expect(watch.hands).toMatchObject({ device: 'keys', player: 0 });
    touch();
    key('KeyZ');
    expect(watch.hands.device, 'a key of the other player').toBe('touch');
    key('KeyJ');
    expect(watch.hands.device).toBe('keys');
    watch.detach();
  });

  it("are each followed, also while the screen is the other one's", () => {
    const watch = watching();
    pads = [null, newPad('Nintendo Switch Pro Controller')];
    pads[1]!.buttons[1]!.pressed = true;
    watch.sample();
    const changed = vi.fn();
    watch.onChange = changed;
    watch.follow(1);
    expect(watch.hands).toMatchObject({ device: 'pad', brand: 'nintendo', player: 1 });
    expect(changed).toHaveBeenCalledTimes(1);
    key('KeyJ');
    expect(watch.hands.device).toBe('pad');
    key('KeyZ');
    expect(watch.hands.device).toBe('keys');
    watch.follow(0);
    expect(watch.hands).toMatchObject({ device: 'keys', player: 0 });
    watch.detach();
  });

  it.each(['polls itself', 'is fed, then draws', 'draws, then is fed'])(
    'take turns on one screen (%s)',
    (how) => {
      const input = new InputManager();
      const parent = document.createElement('div');
      const host = new UiHost({ parent, input, art: testArt(), poll: how === 'polls itself' });
      const seen: InputSnapshot[] = [];
      host.show({ draw: () => [], input: (s) => void seen.push(s) });
      const now = performance.now();
      const frame = (n: number): void => {
        if (how.startsWith('is fed')) host.feed(input.poll(1));
        host.tick(now + n * 16);
        if (how.startsWith('draws')) host.feed(input.poll(1));
      };
      input.setKey('ArrowDown', true);
      input.setKey('KeyX', true);
      host.handTo(1);
      expect(host.devices.hands.player).toBe(1);
      input.setKey('KeyJ', true);
      frame(1);
      const heard = seen.some(({ pressed, y }) => pressed.A || pressed.B || y !== 0);
      expect(heard, 'pressed before it was his turn').toBe(false);
      input.setKey('KeyZ', true);
      frame(2);
      expect(seen.at(-1)).toMatchObject({ pressed: { A: true, B: false }, y: 0 });
      input.setKey('ArrowDown', false);
      frame(3);
      input.setKey('ArrowDown', true);
      frame(4);
      expect(seen.map((s) => s.y).join('')).toMatch(/^0+1$/);
      host.destroy();
    },
  );

  it('get their badges from the keys of this very game', () => {
    const own: KeyMap = { ...KEY_MAPS[0], A: ['KeyQ'] };
    const input = new InputManager({ 0: own, 1: KEY_MAPS[1] });
    const parent = document.createElement('div');
    document.body.append(parent);
    const host = new UiHost({ parent, input, art: testArt() });
    expect(badgeFor('A', host.devices.hands).label).toBe('Q');
    touch();
    key('KeyJ');
    expect(host.devices.hands.device, 'not a key of this game').toBe('touch');
    key('KeyQ');
    expect(host.devices.hands.device).toBe('keys');
    host.destroy();
  });
});
