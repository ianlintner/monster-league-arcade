/**
 * Stick and buttons for two thumbs, drawn into the picture like everything else. The stick stands
 * wherever the left thumb comes down and follows it, so nobody has to look for it; the buttons lie
 * in the arc of a right thumb. They are there only while the players run.
 */
import type { ArcadeButton, InputManager, PlayerIndex } from '../input/InputManager';
import { BLACK, IRON, shift, type Ink } from './colors';
import { badgeFor, type Hands } from './device';
import { capHeight, drawText, textWidth } from './font';
import { cached } from './frame';
import type { Grid } from './grid';
import { bitmap, type Bitmap, type Surface } from './surface';

export type PadButton = Extract<ArcadeButton, 'A' | 'B' | 'C'>;
export const PAD_BUTTONS: readonly PadButton[] = ['A', 'B', 'C'];

export interface Round {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface PadPlan {
  /** Where the stick rests, and how far it can be pushed. */
  readonly stick: Round;
  readonly buttons: Readonly<Record<PadButton, Round>>;
  /** Left of this column a finger steers. */
  readonly middle: number;
}

/** Radius of a button and of the stick in CSS pixels: 64 and 100 across. */
const BUTTON_CSS = 32;
const STICK_CSS = 50;

/** Places for a picture of this size. Upright and lying phones get the same reach for the thumbs. */
export function layoutPad({ w, h, css }: Pick<Grid, 'w' | 'h' | 'css'>): PadPlan {
  // a very narrow window gets smaller ones, never under 44 CSS pixels across
  const fit = Math.min(1, (w * css) / 360);
  const px = (size: number): number => Math.round((size * fit) / css);
  const [r, reach] = [Math.max(px(BUTTON_CSS), Math.ceil(22 / css)), px(STICK_CSS)];
  const edge = px(12);
  const step = r * 2 + px(5);
  const at = (n: number): Round => ({
    x: w - edge - r - step * n,
    y: h - edge - r - Math.round(step * 0.42 * (2 - n)),
    r,
  });
  return {
    stick: { x: edge + reach + px(6), y: h - edge - reach - px(4), r: reach },
    buttons: { A: at(2), B: at(1), C: at(0) },
    middle: Math.round(w * 0.46),
  };
}

/** What thumbs cover of a picture, in game pixels. */
export interface PadCover {
  /** Height that is covered from side to side. */
  readonly bottom: number;
  /** The lower corners, when the room between the thumbs is free. */
  readonly left?: Patch;
  readonly right?: Patch;
}
interface Patch {
  readonly width: number;
  readonly height: number;
}

/** What the pad covers of the picture: both corners when it lies, the lower edge when it stands. */
export function padCover(plan: PadPlan, w: number, h: number): PadCover {
  const { stick, buttons } = plan;
  const left = { width: stick.x + stick.r + 4, height: h - (stick.y - stick.r) + 4 };
  const right = {
    width: w - (buttons.A.x - buttons.A.r) + 4,
    height: h - (buttons.C.y - buttons.C.r) + 4,
  };
  if (h > w) return { bottom: Math.max(left.height, right.height) };
  return { bottom: 0, left, right };
}

interface Steering {
  /** Where the stick stands now, and the finger on it, in game pixels. */
  base: { x: number; y: number };
  tip: { x: number; y: number };
}

/** Push the stick this far before it counts, as a share of its reach. */
const STILL = 0.22;

export class TouchPad {
  /** Takes the fingers; lies over the picture and under the targets of the interface. */
  readonly pane: HTMLElement;
  plan: PadPlan;
  /** Buttons under a finger right now. */
  readonly down = new Set<PadButton>();
  /** What each button does at the moment. One without a word does nothing and stands back. */
  labels: Partial<Record<PadButton, string>> = {};
  private readonly input: InputManager;
  private player: PlayerIndex;
  private grid: Grid;
  private readonly fingers = new Map<number, PadButton | 'stick'>();
  private steering: Steering | null = null;
  private shown = false;

  constructor(doc: Document, input: InputManager, grid: Grid, player: PlayerIndex = 0) {
    this.input = input;
    this.player = player;
    this.grid = grid;
    this.plan = layoutPad(grid);
    this.pane = doc.createElement('div');
    this.pane.dataset.testid = 'touch-pad';
    this.pane.setAttribute('aria-hidden', 'true');
    this.pane.style.cssText =
      'position:absolute;inset:0;touch-action:none;user-select:none;-webkit-user-select:none;pointer-events:none';
    this.pane.addEventListener('pointerdown', this.onDown);
    this.pane.addEventListener('pointermove', this.onMove);
    this.pane.addEventListener('pointerup', this.onUp);
    this.pane.addEventListener('pointercancel', this.onUp);
  }

  get on(): boolean {
    return this.shown;
  }

  /** The picture has another size. */
  fit(grid: Grid): void {
    this.letGo();
    this.grid = grid;
    this.plan = layoutPad(grid);
  }

  /** Two players take turns: from now on the thumbs steer this one. */
  handTo(player: PlayerIndex): void {
    if (player === this.player) return;
    this.letGo();
    this.player = player;
  }

  /** Bring it up for a play, or take it away with everything it holds. */
  show(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.pane.style.pointerEvents = on ? 'auto' : 'none';
    if (!on) this.letGo();
  }

  draw(s: Surface): void {
    const { plan, steering } = this;
    const { x, y, r } = plan.stick;
    const base = steering?.base ?? { x, y };
    drawBase(s, { ...base, r });
    drawKnob(s, steering ? limit(steering, r) : base, Math.round(r * 0.5), steering !== null);
    for (const b of PAD_BUTTONS) {
      drawButton(s, b, plan.buttons[b], this.down.has(b), this.labels[b] !== undefined);
    }
    drawWords(s, placeWords(plan, this.labels, s.w));
  }

  dispose(): void {
    this.letGo();
    this.pane.remove();
  }

  private at(e: PointerEvent): { x: number; y: number } {
    const box = this.pane.getBoundingClientRect();
    const { css } = this.grid;
    return { x: (e.clientX - box.left) / css, y: (e.clientY - box.top) / css };
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.button > 0) return;
    // the page keeps its focus, so a keyboard next to the screen still works
    e.preventDefault();
    const at = this.at(e);
    const button = buttonAt(this.plan, at);
    if (!button && (at.x >= this.plan.middle || this.steering)) return;
    this.pane.setPointerCapture?.(e.pointerId);
    this.fingers.set(e.pointerId, button ?? 'stick');
    if (button) this.press(button, true);
    else this.steering = { base: at, tip: at };
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (this.fingers.get(e.pointerId) !== 'stick' || !this.steering) return;
    const { r } = this.plan.stick;
    const tip = this.at(e);
    const { base } = this.steering;
    const far = Math.hypot(tip.x - base.x, tip.y - base.y);
    // the stick is dragged along, so that turning round never needs a long way back
    const pull = far > r ? (far - r) / far : 0;
    this.steering = {
      base: { x: base.x + (tip.x - base.x) * pull, y: base.y + (tip.y - base.y) * pull },
      tip,
    };
    this.steer();
  };

  private readonly onUp = (e: PointerEvent): void => {
    const held = this.fingers.get(e.pointerId);
    if (held === undefined) return;
    this.fingers.delete(e.pointerId);
    if (held === 'stick') {
      this.steering = null;
      this.steer();
    } else if (![...this.fingers.values()].includes(held)) this.press(held, false);
  };

  private steer(): void {
    const { steering, input, player } = this;
    const x = steering ? (steering.tip.x - steering.base.x) / this.plan.stick.r : 0;
    const y = steering ? (steering.tip.y - steering.base.y) / this.plan.stick.r : 0;
    const push = Math.hypot(x, y);
    // a small push is a push: nobody wants to walk because his thumb is short
    input.setTouchStick(player, push < STILL ? null : { x: x / push, y: y / push });
  }

  private press(button: PadButton, on: boolean): void {
    if (on) this.down.add(button);
    else this.down.delete(button);
    this.input.setTouch(this.player, button, on);
  }

  private letGo(): void {
    for (const button of [...this.down]) this.press(button, false);
    this.fingers.clear();
    if (!this.steering) return;
    this.steering = null;
    this.steer();
  }
}

/** The button a finger means: the nearest one, up to half its size beside it. */
export function buttonAt(plan: PadPlan, at: { x: number; y: number }): PadButton | null {
  let best: PadButton | null = null;
  let least = Infinity;
  for (const b of PAD_BUTTONS) {
    const { x, y, r } = plan.buttons[b];
    const far = Math.hypot(at.x - x, at.y - y) / r;
    if (far < Math.min(least, 1.5)) [best, least] = [b, far];
  }
  return best;
}

/** The tip of the stick, never outside its ring. */
function limit({ base, tip }: Steering, r: number): { x: number; y: number } {
  const far = Math.hypot(tip.x - base.x, tip.y - base.y);
  const by = far > r ? r / far : 1;
  return { x: base.x + (tip.x - base.x) * by, y: base.y + (tip.y - base.y) * by };
}

/** A ring of `thick` pixels with light from the top left, between two black edges. */
function hoop(r: number, thick: number, tone: Ink, fill: Ink = 0): Bitmap {
  return cached(`hoop/${r}/${thick}/${tone}/${fill}`, () => {
    const n = r * 2 + 1;
    const out = bitmap(n, n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const d = Math.hypot(x - r, y - r);
        if (d > r + 0.3) continue;
        const lit = (r - x + (r - y)) / r;
        let c = fill;
        if (d > r - 0.7) c = BLACK;
        else if (d > r - 0.7 - thick) c = shift(tone, lit > 0.8 ? 1 : lit < -0.8 ? -2 : 0);
        else if (d > r - 1.7 - thick) c = BLACK;
        out.data[y * n + x] = c;
      }
    return out;
  });
}

/** Darken a disc of the field, so the ring reads over bright grass and white lines. */
function dim(s: Surface, { x, y, r }: Round, levels: number): void {
  for (let row = -r; row <= r; row++) {
    const half = Math.floor(Math.sqrt(r * r - row * row));
    s.shade(Math.round(x) - half, Math.round(y) + row, half * 2 + 1, 1, levels);
  }
}

const put = (s: Surface, pic: Bitmap, { x, y }: { x: number; y: number }): void =>
  s.blit(pic, Math.round(x) - (pic.w >> 1), Math.round(y) - (pic.h >> 1));

function drawBase(s: Surface, at: Round): void {
  dim(s, { ...at, r: at.r - 1 }, 1);
  put(s, hoop(at.r, 2, IRON[4]!), at);
}

function drawKnob(s: Surface, at: { x: number; y: number }, r: number, held: boolean): void {
  put(s, hoop(r, 3, IRON[held ? 1 : 3]!, held ? IRON[4] : IRON[6]), at);
}

const HANDS: Hands = { device: 'touch', brand: 'other', player: 0 };

function drawButton(s: Surface, button: PadButton, at: Round, held: boolean, use: boolean): void {
  const look = badgeFor(button, HANDS);
  if (!held) dim(s, { ...at, r: at.r - 1 }, 2);
  put(s, hoop(at.r, 3, use || held ? look.ring : IRON[5]!, held ? look.dark : 0), at);
  const font = at.r >= 20 ? 'head' : 'high';
  const x = Math.round(at.x) - (textWidth(font, button) >> 1);
  const y = Math.round(at.y) - (capHeight(font) >> 1) + (held ? 1 : 0);
  drawText(s, button, x, y, { font, style: held ? 'gold' : use ? 'bone' : 'dim' });
}

/** One line of what a button does, where it is written: the box of its letters. */
export interface PadWord {
  readonly button: PadButton;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Room between two words, and between a word and what it must not touch. */
const GAP = 2;

/** Two lines at the space nearest to the middle, for words that are wider than the picture. */
function lines(word: string, width: number): readonly string[] {
  if (textWidth('text', word) <= width - 6) return [word];
  const spaces = [...word.matchAll(/ /g)].map(({ index }) => index);
  const half = word.length / 2;
  const at = spaces.sort((a, b) => Math.abs(a - half) - Math.abs(b - half))[0];
  return at === undefined ? [word] : [word.slice(0, at), word.slice(at + 1)];
}

/**
 * Where the words go: each one right over its own button, across its upper edge. Buttons lie in an
 * arc and words can be long, so one that would run under another button or into a word that is there
 * already slides aside as long as it still reaches over its own button, and climbs above it if not.
 */
export function placeWords(
  plan: PadPlan,
  labels: Partial<Record<PadButton, string>>,
  width: number,
): PadWord[] {
  const placed: PadWord[] = [];
  const tall = capHeight('text');
  // the highest button first: its word has the least in its way
  for (const button of [...PAD_BUTTONS].reverse()) {
    const word = labels[button];
    if (!word) continue;
    const { x, y, r } = plan.buttons[button];
    const rows = lines(word, width);
    const w = Math.max(...rows.map((row) => textWidth('text', row)));
    const h = rows.length * (tall + GAP) - GAP;
    const inside = (left: number): number => Math.max(3, Math.min(left, width - w - 3));
    let left = inside(Math.round(x - w / 2));
    let top = y - r - 5 - (h - tall);
    for (let tries = 0; tries < 8; tries++) {
      const inTheWay = obstacle(plan, placed, button, { x: left, y: top, w, h });
      if (!inTheWay) break;
      const aside = inside(
        inTheWay.x + inTheWay.w / 2 > x
          ? Math.floor(inTheWay.x) - GAP - w
          : Math.ceil(inTheWay.x + inTheWay.w) + GAP,
      );
      const stillOver = aside <= x && x <= aside + w;
      if (stillOver && !obstacle(plan, placed, button, { x: aside, y: top, w, h })) left = aside;
      else top = Math.floor(inTheWay.y) - h - GAP;
    }
    let row = top;
    for (const text of rows) {
      const narrow = textWidth('text', text);
      placed.push({ button, text, x: left + ((w - narrow) >> 1), y: row, w: narrow, h: tall });
      row += tall + GAP;
    }
  }
  return placed;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The first other button or word that a word in this box would run into, as far as it reaches. */
function obstacle(plan: PadPlan, words: readonly PadWord[], own: PadButton, box: Box): Box | null {
  for (const button of PAD_BUTTONS) {
    if (button === own) continue;
    const { x, y, r } = plan.buttons[button];
    const dy = Math.max(box.y - y, 0, y - box.y - box.h);
    const dx = Math.max(box.x - x, 0, x - box.x - box.w);
    if (Math.hypot(dx, dy) > r) continue;
    // as wide as the disc is at the height of the word, as high as the disc
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    return { x: x - half, y: y - r, w: half * 2, h: r * 2 };
  }
  return (
    words.find(
      (word) =>
        word.button !== own &&
        box.x < word.x + word.w + GAP &&
        word.x < box.x + box.w + GAP &&
        box.y < word.y + word.h + 1 &&
        word.y < box.y + box.h + 1,
    ) ?? null
  );
}

function drawWords(s: Surface, words: readonly PadWord[]): void {
  for (const { text, x, y } of words) drawText(s, text, x, y, { font: 'text', style: 'gold' });
}
