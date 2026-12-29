/**
 * Which device is in each player's hands, and what its buttons are called. The game reads input only
 * through `InputManager`; this file only looks at where the last new press came from.
 */
import {
  KEY_MAPS,
  GAMEPAD_BUTTONS,
  type ArcadeButton,
  type KeyMap,
  type PlayerIndex,
} from '../input/InputManager';
import { SLOT_INK, ink, type Ink } from './colors';
import type { Direction } from './icons';

export type Device = 'keys' | 'pad' | 'touch';
export type PadBrand = 'xbox' | 'playstation' | 'nintendo' | 'other';

export interface Hands {
  device: Device;
  brand: PadBrand;
  player: PlayerIndex;
  /** The keys of this game; the shared arcade keys when left out. */
  keys?: KeyMap;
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
  KEY_NAMES[code] ??
  code
    .replace(/^(Key|Digit|Numpad)/, '')
    .replace(/(Left|Right)$/, '')
    .toUpperCase();

/** The first key for something; a player without one of his own shares the first player's. */
const keyOf = (control: ArcadeButton | Direction, { keys, player }: Hands): string =>
  keyName((keys ?? KEY_MAPS[player])[control][0] ?? KEY_MAPS[0][control][0]!);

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
    return { shape: 'key', label: keyOf(button, hands), ring: own.ring, dark: own.dark };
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
export function directionKey(dir: Direction, hands: Hands): BadgeLook {
  const own = SLOT_INK.START;
  return { shape: 'key', label: keyOf(dir, hands), ring: own.ring, dark: own.dark };
}

/** Spoken name of a button at the start of a sentence: "J key", "Lower button", "Tap A". */
export function buttonName(button: ArcadeButton, hands: Hands): string {
  const look = badgeFor(button, hands);
  if (hands.device === 'keys') return `${look.label} key`;
  if (hands.device === 'touch') return `Tap ${look.label}`;
  return `${look.label.charAt(0)}${look.label.slice(1).toLowerCase()} button`;
}

const PLAYERS = [0, 1] as const;
/** Pad buttons that count: the game's own, and the cross. */
const PAD_INPUTS = [...Object.values(GAMEPAD_BUTTONS), 12, 13, 14, 15];
/** A stick counts as pushed from here on, and as let go only well before that. */
const PUSHED = 0.5;
const LET_GO = 0.3;

/**
 * Follows both players: each one's device is the last on which he pressed something new. Holding or
 * letting go of a button changes nothing. `hands` are those of the player whose screen it is.
 */
export class DeviceWatch {
  /** Called whenever the badges need to change. */
  onChange: (() => void) | null = null;
  private readonly both: [Hands, Hands];
  private player: PlayerIndex = 0;
  /** What was down on each pad at the last look. */
  private readonly down: [Set<string>, Set<string>] = [new Set(), new Set()];
  private win: Window | null = null;

  constructor(maps: Readonly<Record<PlayerIndex, KeyMap>> = KEY_MAPS) {
    const of = (player: PlayerIndex): Hands => ({
      device: 'keys',
      brand: 'other',
      player,
      keys: maps[player],
    });
    this.both = [of(0), of(1)];
  }

  get hands(): Hands {
    return this.both[this.player];
  }

  /** What one of the players holds, whoever's screen it is. */
  handsOf(player: PlayerIndex): Hands {
    return this.both[player];
  }

  /** Say what somebody holds before he has pressed anything. */
  set hands(hands: Hands) {
    this.both[hands.player] = hands;
    this.player = hands.player;
  }

  /** The screen is this player's from now on. */
  follow(player: PlayerIndex): void {
    if (player === this.player) return;
    this.player = player;
    this.onChange?.();
  }

  attach(win: Window): void {
    this.detach();
    this.win = win;
    win.addEventListener('keydown', this.onKey, true);
    win.addEventListener('pointerdown', this.onPointer, true);
    const coarse =
      typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
    if (coarse) PLAYERS.forEach((p) => this.use(p, 'touch'));
    // what is down already was not pressed for this screen
    for (const p of PLAYERS) this.down[p] = this.look(p, this.padOf(p));
  }

  detach(): void {
    this.win?.removeEventListener('keydown', this.onKey, true);
    this.win?.removeEventListener('pointerdown', this.onPointer, true);
    this.win = null;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    for (const p of PLAYERS) {
      const keys = this.both[p].keys ?? KEY_MAPS[p];
      if ((Object.values(keys) as string[][]).some((codes) => codes.includes(e.code)))
        this.use(p, 'keys');
    }
  };

  /** Fingers belong to the player whose screen it is. */
  private readonly onPointer = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') this.use(this.player, 'touch');
  };

  /** Look for new presses on the pads; call once per frame. Each player has the pad of his number. */
  sample(): void {
    for (const p of PLAYERS) {
      const pad = this.padOf(p);
      const now = this.look(p, pad);
      const fresh = [...now].some((x) => !this.down[p].has(x));
      this.down[p] = now;
      if (pad && fresh) this.use(p, 'pad', padBrand(pad.id));
    }
  }

  private padOf(player: PlayerIndex): Gamepad | null {
    const nav = this.win?.navigator;
    if (!nav || typeof nav.getGamepads !== 'function') return null;
    return nav.getGamepads()[player] ?? null;
  }

  /** Everything that is down on a pad right now. */
  private look(player: PlayerIndex, pad: Gamepad | null): Set<string> {
    const now = new Set<string>();
    if (!pad) return now;
    for (const b of PAD_INPUTS) if (pad.buttons[b]?.pressed) now.add(`button ${b}`);
    pad.axes.slice(0, 2).forEach((v, axis) => {
      const push = `stick ${axis} ${v < 0 ? '-' : '+'}`;
      if (Math.abs(v) > (this.down[player].has(push) ? LET_GO : PUSHED)) now.add(push);
    });
    return now;
  }

  private use(player: PlayerIndex, device: Device, brand = this.both[player].brand): void {
    const old = this.both[player];
    if (old.device === device && old.brand === brand) return;
    this.both[player] = { ...old, device, brand };
    if (player === this.player) this.onChange?.();
  }
}
