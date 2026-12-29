/**
 * Puts the interface on the page: one canvas at a whole-number zoom over the match, input from the
 * shared `InputManager`, touches turned into button presses, words into the live region.
 */
import {
  emptySnapshot,
  type ButtonStates,
  type InputManager,
  type InputSnapshot,
  type PlayerIndex,
} from '../input/InputManager';
import type { Art } from './art';
import { DeviceWatch } from './device';
import { pickGrid, type Grid } from './grid';
import type { Direction } from './icons';
import { Echo, type Answer } from './echo';
import { swallowPress } from './lastPress';
import { LiveText } from './live';
import { heading } from './steps';
import { Surface, type Rect } from './surface';
import { makeUi, pick, type Hot, type Insets, type Ui } from './ui';

export interface Screen {
  /** Draw the picture `t` seconds after the screen opened; return what can be touched. */
  draw(ui: Ui, t: number, dt: number): readonly Hot[];
  /** Button and stick input, once for every look at it; an empty one before the first picture. */
  input?(snap: InputSnapshot, t: number): void;
  /** A touch on something that is not a game button. */
  tap?(id: string): void;
  /** What a screen reader hears; said again whenever it changes. */
  words?(ui: Ui): string;
  /** What became of the last press, said at once next to the words. */
  news?(ui: Ui): string;
  /** What the buttons do and what there is to choose from; not repeated with every step. */
  actions?(ui: Ui): string;
  /** The standing score, kept in hidden text without being read out by itself. */
  facts?(): string;
  /** Say the words at once instead of politely (results). */
  readonly urgent?: boolean;
  /** It lies over a game that goes on: a touch beside its targets is for the game. */
  readonly over?: boolean;
  /** The buttons belong to the game right now, so none of them is answered with a sound. */
  readonly quiet?: boolean;
}

/** Targets with these names press the game button itself. */
const BUTTONS = new Set(['A', 'B', 'C', 'START', 'up', 'down', 'left', 'right']);

/**
 * A picture that somebody else shows, for example the one of a running match. Whoever shows it
 * paints first, then ticks the host, then puts both on the screen at once.
 */
export interface Backing {
  readonly canvas: HTMLCanvasElement;
  readonly grid: Grid;
  /** The memory of the picture. What the interface does not touch stays as it is. */
  readonly surface: Surface;
}

export interface HostOptions {
  parent: HTMLElement;
  input: InputManager;
  art: Art;
  player?: PlayerIndex;
  /**
   * Set to false when the game polls the input itself (a press is delivered only once). It then
   * hands every snapshot on with `feed`, and the interface takes none of its presses.
   */
  poll?: boolean;
  /**
   * Draw into this picture instead of a canvas of its own. It lies clear of notches, and whoever
   * changes it calls `resize`.
   */
  backing?: () => Backing;
  /** A press did something, or a step went to another choice: the moment for a sound. */
  onAnswer?: (by: Answer) => void;
  win?: Window;
}

function ownCanvas(doc: Document): HTMLCanvasElement {
  const canvas = doc.createElement('canvas');
  canvas.dataset.testid = 'ui16';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText =
    'position:fixed;left:0;top:0;max-width:none;image-rendering:pixelated;pointer-events:none';
  return canvas;
}

/** Make something on the page as large as the picture. */
function fill({ style }: HTMLElement, { w, h, css }: Grid): void {
  style.width = `${w * css}px`;
  style.height = `${h * css}px`;
}

export class UiHost {
  readonly canvas: HTMLCanvasElement;
  /** What takes the touches: a pane over the picture, as large as it, or only as large as the targets. */
  readonly glass: HTMLElement;
  readonly live: LiveText;
  readonly devices: DeviceWatch;
  grid: Grid = { w: 1, h: 1, zoom: 1, css: 1 };
  /** The latest targets, for touch and for tests. */
  hots: readonly Hot[] = [];
  /** Average drawing time in milliseconds. */
  cost = 0;
  /** When the screen on show was opened, on the clock that `tick` is given. */
  opened = 0;
  private screen: Screen | null = null;
  private last = 0;
  private shape = '';
  private surface = new Surface(1, 1);
  private image: ImageData | null = null;
  /** Game button under each finger. */
  private readonly held = new Map<number, string>();
  /** Every finger that is down, also when it holds nothing any more. */
  private readonly fingers = new Set<number>();
  /**
   * The moment of the first picture of this screen for this player, on the clock of the input. What
   * was pressed before it was meant for something else. Infinity as long as there is none.
   */
  private since = Infinity;
  /** Where the stick was pushed at that moment: it counts again once it was let go or turned. */
  private stale: Direction | null = null;
  /** The last push in a snapshot made by hand, of which the input knows nothing. */
  private byHand: Direction | null = null;
  /** The last looks at the input that were handed on: a game may hand one on twice. */
  private readonly given: number[] = [];
  /** Touches nobody has read yet, by the moment they came, and those of them that are over. */
  private readonly fresh = new Map<string, number>();
  private readonly lifted = new Set<string>();
  private readonly probe: HTMLElement;
  private readonly win: Window;
  private readonly input: InputManager;
  private readonly art: Art;
  private player: PlayerIndex;
  private readonly polls: boolean;
  private readonly calm: MediaQueryList | null;
  private readonly backing: (() => Backing) | null;
  private readonly echo = new Echo();
  private readonly onAnswer: ((by: Answer) => void) | null;

  constructor(o: HostOptions) {
    this.win = o.win ?? window;
    this.input = o.input;
    this.art = o.art;
    this.player = o.player ?? 0;
    this.polls = o.poll ?? true;
    this.backing = o.backing ?? null;
    this.onAnswer = o.onAnswer ?? null;
    const doc = this.win.document;
    this.canvas = this.backing?.().canvas ?? ownCanvas(doc);
    this.glass = doc.createElement('div');
    this.glass.dataset.testid = 'ui16-glass';
    this.glass.setAttribute('aria-hidden', 'true');
    this.glass.style.cssText = `position:${this.backing ? 'absolute' : 'fixed'};left:0;top:0;touch-action:none;user-select:none;-webkit-user-select:none`;
    this.probe = doc.createElement('div');
    this.probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    this.live = new LiveText(doc);
    if (!this.backing) o.parent.append(this.canvas);
    o.parent.append(this.glass, this.live.root, this.probe);
    this.calm =
      typeof this.win.matchMedia === 'function'
        ? this.win.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    this.devices = new DeviceWatch({ 0: o.input.keysOf(0), 1: o.input.keysOf(1) });
    this.devices.follow(this.player);
    this.devices.attach(this.win);
    this.glass.addEventListener('pointerdown', this.onDown);
    this.glass.addEventListener('pointerup', this.onUp);
    this.glass.addEventListener('pointercancel', this.onUp);
    this.win.addEventListener('blur', this.releaseAll);
    this.win.addEventListener('resize', this.resize);
    this.resize();
  }

  /** Open a screen. Nothing of the last one goes on: no target, no press, no push, no words. */
  show(screen: Screen): void {
    this.releaseAll();
    this.hots = [];
    this.cut(false);
    this.since = Infinity;
    this.live.clear();
    this.screen = screen;
    this.opened = this.last = this.win.performance.now();
  }

  /** Two players take turns on one screen: from now on it reads and names this player's buttons. */
  handTo(player: PlayerIndex): void {
    if (player === this.player) return;
    this.releaseAll();
    this.player = player;
    this.since = Infinity;
    this.devices.follow(player);
  }

  destroy(): void {
    this.releaseAll();
    if (this.fingers.size > 0) swallowPress(this.win);
    this.devices.detach();
    this.win.removeEventListener('blur', this.releaseAll);
    this.win.removeEventListener('resize', this.resize);
    if (!this.backing) this.canvas.remove();
    this.glass.remove();
    this.live.root.remove();
    this.probe.remove();
  }

  /** One frame: input, drawing, words. */
  tick(now: number): void {
    const { screen } = this;
    if (!screen) return;
    this.devices.sample();
    const t = Math.max(0, (now - this.opened) / 1000);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.polls) this.give(this.input.poll(this.player), t);
    // whatever was pushed on another screen, or by the other player, is let go
    else if (this.since === Infinity) screen.input?.(emptySnapshot(), t);
    // the input may have opened another screen; that one draws from its own start
    if (this.screen !== screen) return;
    const begun = this.win.performance.now();
    // a press from here on is for the new picture; pads are heard only when they are asked
    this.input.sampleGamepads();
    const { player, input } = this;
    const { moment } = input;
    const ui = makeUi(this.grid, this.art, this.devices.hands, {
      surface: this.surface,
      safe: this.insets,
      calm: this.calm?.matches ?? false,
      moment,
    });
    if (!this.backing) this.surface.clear();
    const hots = screen.draw(ui, t, dt);
    // a banner that ends may have opened another screen; then nothing of this one is written back
    if (this.screen !== screen) return;
    this.hots = hots;
    this.cut(screen.over ?? false);
    if (this.since === Infinity && this.player === player) {
      this.since = moment;
      this.stale = heading(input.direction(player)) ?? this.byHand;
    }
    if (this.image) this.canvas.getContext('2d')?.putImageData(this.image, 0, 0);
    this.cost += (this.win.performance.now() - begun - this.cost) * 0.05;
    if (screen.facts) this.live.facts(screen.facts());
    if (screen.news) this.live.news(screen.news(ui));
    const words = screen.words?.(ui) ?? '';
    if (screen.words) this.live.say(words, screen.urgent);
    const by = this.echo.hear(words, now / 1000);
    if (by) this.onAnswer?.(by);
    if (screen.actions) this.live.actions(screen.actions(ui));
  }

  /**
   * Input from a game that polls for itself: every snapshot it has polled, before or after `tick`. In
   * a frame without a new one it may hand on the last one again.
   */
  feed(snap: InputSnapshot): void {
    this.give(snap, Math.max(0, (this.last - this.opened) / 1000));
  }

  /**
   * Hand a look at the input on to the screen, without what was not meant for it. A press counts when
   * it was made after the first picture, and only once. What was looked up before that picture, like
   * the press that has opened the screen, says nothing about now.
   */
  private give(snap: InputSnapshot, t: number): void {
    const { polled = Infinity, came } = snap;
    const { since, given } = this;
    let heard = emptySnapshot();
    if (polled > since) {
      if (heading(snap) !== this.stale) this.stale = null;
      heard = { ...snap, pressed: { ...snap.pressed }, ...(this.stale && { x: 0, y: 0 }) };
      const again = given.includes(polled);
      for (const b of Object.keys(heard.pressed) as (keyof ButtonStates)[])
        if (again || (came?.[b] ?? polled) <= since) heard.pressed[b] = false;
    }
    this.byHand = snap.polled === undefined ? heading(snap) : null;
    if (snap.polled !== undefined) given.push(polled);
    if (given.length > 4) given.shift();
    // a press that steers a player is no answer to anything
    this.echo.press(this.screen?.quiet ? emptySnapshot() : heard, this.last / 1000);
    this.screen?.input?.(heard, t);
    this.settle(polled);
  }

  /**
   * Over a game the pane is cut down to the targets. Every other touch goes to what lies below, and
   * the focus of the page with it, so a finger can still steer there.
   */
  private cut(over: boolean): void {
    const { css } = this.grid;
    const piece = ({ x, y, w, h }: Rect): string =>
      `M${x * css} ${y * css}h${w * css}v${h * css}h${-w * css}z`;
    const pieces = this.hots.flatMap(({ seen, box }) => [piece(seen), piece(box)]);
    const shape = over ? `path("M0 0z${pieces.join('')}")` : 'none';
    if (shape !== this.shape) this.glass.style.clipPath = this.shape = shape;
  }

  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  readonly resize = (): void => {
    const { win, canvas, glass } = this;
    this.hots = [];
    if (this.backing) {
      const { grid, surface } = this.backing();
      this.grid = grid;
      this.surface = surface;
      fill(glass, grid);
      return;
    }
    const grid = pickGrid(win.innerWidth, win.innerHeight, win.devicePixelRatio || 1);
    this.grid = grid;
    fill(canvas, grid);
    fill(glass, grid);
    if (canvas.width !== grid.w || canvas.height !== grid.h || !this.image) {
      canvas.width = grid.w;
      canvas.height = grid.h;
      this.surface = new Surface(grid.w, grid.h);
      this.image =
        typeof ImageData === 'undefined' ? null : new ImageData(this.surface.bytes, grid.w, grid.h);
    }
    const pad = win.getComputedStyle(this.probe);
    const px = (v: string): number => Math.ceil((parseFloat(v) || 0) / grid.css);
    this.insets = {
      top: px(pad.paddingTop),
      right: px(pad.paddingRight),
      bottom: px(pad.paddingBottom),
      left: px(pad.paddingLeft),
    };
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (e.button > 0) return;
    const box = this.canvas.getBoundingClientRect();
    const id = pick(
      this.hots,
      (e.clientX - box.left) / this.grid.css,
      (e.clientY - box.top) / this.grid.css,
    );
    if (!id) return;
    // keep keyboard focus where it is, so keys still reach the game
    e.preventDefault();
    this.fingers.add(e.pointerId);
    if (!BUTTONS.has(id)) {
      this.screen?.tap?.(id);
      return;
    }
    this.glass.setPointerCapture?.(e.pointerId);
    this.held.set(e.pointerId, id);
    this.input.setTouch(this.player, id, true);
    this.fresh.set(id, this.input.moment);
  };

  private readonly onUp = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId);
    const id = this.held.get(e.pointerId);
    if (id === undefined) return;
    this.held.delete(e.pointerId);
    if (this.fresh.has(id)) this.lifted.add(id);
    else this.release(id);
  };

  private release(id: string): void {
    if (![...this.held.values()].includes(id)) this.input.setTouch(this.player, id, false);
  }

  /**
   * After a look at the input. A touch that was shorter is released only now: directions are read as
   * "held at this moment" and would be lost.
   */
  private settle(polled: number): void {
    for (const [id, moment] of this.fresh) {
      // handed on again, and polled before the finger came down
      if (moment > polled) continue;
      this.fresh.delete(id);
      if (this.lifted.delete(id)) this.release(id);
    }
  }

  private readonly releaseAll = (): void => {
    for (const id of [...this.held.values(), ...this.lifted])
      this.input.setTouch(this.player, id, false);
    this.held.clear();
    this.lifted.clear();
    this.fresh.clear();
  };
}
