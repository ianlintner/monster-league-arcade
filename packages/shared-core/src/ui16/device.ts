/**
 * Which device is in the player's hands right now, and what its buttons are called. The game reads
 * input only through `InputManager`; this file only looks at where the last press came from.
 */
import {
  KEY_MAPS,
  GAMEPAD_BUTTONS,
  type ArcadeButton,
  type PlayerIndex,
} from '../input/InputManager';
import { SLOT_INK, ink, type Ink } from './colors';

export type Device = 'keys' | 'pad' | 'touch';
export type PadBrand = 'xbox' | 'playstation' | 'nintendo' | 'other';

export interface Hands {
  device: Device;
  brand: PadBrand;
  player: PlayerIndex;
}

export function padBrand(id: string): PadBrand {
  const s = id.toLowerCase();
  if (/xbox|xinput|045e/.test(s)) return 'xbox';
  if (/playstation|dualshock|dualsense|054c|wireless controller/.test(s)) return 'playstation';
  if (/nintendo|switch|joy-con|057e/.test(s)) return 'nintendo';
  return 'other';
}

export type BadgeShape = 'round' | 'key' | 'pill' | 'tap';
export type Sign = 'cross' | 'circle' | 'square' | 'south' | 'east' | 'west';

export interface BadgeLook {
  shape: BadgeShape;
  /** Text on the badge, or a drawn sign. */
  label: string;
  sign?: Sign;
  ring: Ink;
  dark: Ink;
}

const KEY_NAMES: Record<string, string> = {
  Space: 'SPACE',
  Enter: 'ENTER',
  Escape: 'ESC',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};
export const keyName = (code: string): string =>
  KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, '').toUpperCase();

/** What each face button is called on each make of pad, in the order A, B, C of the game. */
const PAD_FACE: Record<
  PadBrand,
  Record<'A' | 'B' | 'C', { label: string; sign?: Sign; ink: string[] }>
> = {
  xbox: {
    A: { label: 'A', ink: ['260', '130'] },
    B: { label: 'B', ink: ['710', '400'] },
    C: { label: 'X', ink: ['257', '124'] },
  },
  playstation: {
    A: { label: 'CROSS', sign: 'cross', ink: ['457', '224'] },
    B: { label: 'CIRCLE', sign: 'circle', ink: ['733', '411'] },
    C: { label: 'SQUARE', sign: 'square', ink: ['736', '413'] },
  },
  nintendo: {
    A: { label: 'B', ink: ['760', '430'] },
    B: { label: 'A', ink: ['710', '400'] },
    C: { label: 'Y', ink: ['260', '130'] },
  },
  other: {
    A: { label: 'LOWER BUTTON', sign: 'south', ink: ['260', '130'] },
    B: { label: 'RIGHT BUTTON', sign: 'east', ink: ['710', '400'] },
    C: { label: 'LEFT BUTTON', sign: 'west', ink: ['760', '430'] },
  },
};

/** The badge for one game button on the device in use. */
export function badgeFor(button: ArcadeButton, hands: Hands): BadgeLook {
  const own = SLOT_INK[button];
  if (hands.device === 'keys') {
    const label = keyName(KEY_MAPS[hands.player][button][0]!);
    return { shape: 'key', label, ring: own.ring, dark: own.dark };
  }
  if (button === 'START') {
    const label = hands.device === 'pad' && hands.brand === 'playstation' ? 'OPTIONS' : 'START';
    return { shape: 'pill', label, ring: own.ring, dark: own.dark };
  }
  if (hands.device === 'touch')
    return { shape: 'tap', label: button, ring: own.ring, dark: own.dark };
  const face = PAD_FACE[hands.brand][button];
  return {
    shape: 'round',
    label: face.label,
    sign: face.sign,
    ring: ink(face.ink[0]!),
    dark: ink(face.ink[1]!),
  };
}

/** The badge for a direction on a keyboard; pads show their own cross, touch needs none. */
export function directionKey(
  dir: 'up' | 'down' | 'left' | 'right',
  player: PlayerIndex,
): BadgeLook {
  const own = SLOT_INK.START;
  return {
    shape: 'key',
    label: keyName(KEY_MAPS[player][dir][0]!),
    ring: own.ring,
    dark: own.dark,
  };
}

/** Spoken name of a button at the start of a sentence: "J key", "Lower button", "Tap A". */
export function buttonName(button: ArcadeButton, hands: Hands): string {
  const look = badgeFor(button, hands);
  if (hands.device === 'keys') return `${look.label} key`;
  if (hands.device === 'touch') return `Tap ${look.label}`;
  return `${look.label.charAt(0)}${look.label.slice(1).toLowerCase()} button`;
}

const MAPPED = new Set(Object.values(KEY_MAPS).flatMap((m) => Object.values(m).flat() as string[]));

/** Follows the last device that was pressed. */
export class DeviceWatch {
  hands: Hands = { device: 'keys', brand: 'other', player: 0 };
  /** Called whenever the badges need to change. */
  onChange: (() => void) | null = null;
  private win: Window | null = null;

  attach(win: Window): void {
    this.detach();
    this.win = win;
    win.addEventListener('keydown', this.onKey, true);
    win.addEventListener('pointerdown', this.onPointer, true);
    const coarse =
      typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
    if (coarse) this.use('touch');
    this.sample();
  }

  detach(): void {
    this.win?.removeEventListener('keydown', this.onKey, true);
    this.win?.removeEventListener('pointerdown', this.onPointer, true);
    this.win = null;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (MAPPED.has(e.code)) this.use('keys');
  };

  private readonly onPointer = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') this.use('touch');
  };

  /** Look for pressed pad buttons; call once per frame. */
  sample(): void {
    const nav = this.win?.navigator;
    if (!nav || typeof nav.getGamepads !== 'function') return;
    for (const pad of nav.getGamepads()) {
      if (!pad) continue;
      const pressed =
        Object.values(GAMEPAD_BUTTONS).some((b) => pad.buttons[b]?.pressed) ||
        [12, 13, 14, 15].some((b) => pad.buttons[b]?.pressed) ||
        pad.axes.slice(0, 2).some((v) => Math.abs(v) > 0.5);
      if (pressed) this.use('pad', padBrand(pad.id));
    }
  }

  private use(device: Device, brand: PadBrand = this.hands.brand): void {
    if (this.hands.device === device && this.hands.brand === brand) return;
    this.hands = { ...this.hands, device, brand };
    this.onChange?.();
  }
}
