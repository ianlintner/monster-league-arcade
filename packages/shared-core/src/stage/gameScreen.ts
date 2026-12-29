/**
 * The one picture of a whole visit. The menus are drawn into it, then the match, then the interface
 * over the match, up to the final score and the next kick-off. The page around it never changes, so
 * nothing on it can jump, and what lies over the field is shown in the same moment as the field.
 */
import type { InputManager, PlayerIndex } from '../input/InputManager';
import type { Art } from '../ui16/art';
import { UiHost, type Backing, type HostOptions, type Screen } from '../ui16/host';
import { BAR_H } from '../ui16/scorebar';
import { Surface } from '../ui16/surface';
import { TouchPad, padCover, type PadCover, type PadPlan } from '../ui16/touchPad';
import type { Hot } from '../ui16/ui';
import { toPicture } from './colour9';
import type { PictureInsets } from './followCamera';
import type { PixelGrid } from './pixelGrid';
import type { Picture } from './picture';
import type { Layer } from './stage';
import { StageScreen, type StagePlace } from './stageScreen';

const NIGHT = toPicture(0x000000);
const FREE: PadCover = { bottom: 0 };

/** Hears about the picture at once and whenever it changes, or what is covered of it. */
export type OnPicture = (picture: Picture, insets: PictureInsets, grid: PixelGrid) => void;

/** What is covered of the field while the players run: by the score bar and by the thumbs. */
export function insetsOf({ bottom, left, right }: PadCover): PictureInsets {
  const corners = { ...(left && { lowerLeft: left }), ...(right && { lowerRight: right }) };
  return { top: BAR_H, right: 0, bottom, left: 0, ...corners };
}

/**
 * What somebody can see and press right now, as `window.__screen`. For tests that play like a person:
 * a finger goes where a button is drawn, in a menu as in a match.
 */
export interface ScreenHandle {
  readonly grid: PixelGrid;
  readonly picture: Picture;
  /** What can be touched, in pixels of the picture. */
  readonly hots: readonly Hot[];
  /** Stick and buttons, while they are there. */
  readonly pad: PadPlan | null;
}

export interface GameScreenOptions {
  readonly place: StagePlace;
  /** Everything reads the same input, so a press is never lost between a menu and the match. */
  readonly input: InputManager;
  readonly art: Art;
  /** A press did something, or a step went to another choice. */
  readonly onAnswer?: HostOptions['onAnswer'];
}

export class GameScreen {
  readonly screen: StageScreen;
  readonly host: UiHost;
  /** Stick and buttons for thumbs. The match says when they are of use. */
  readonly pad: TouchPad;
  private readonly input: InputManager;
  private backing: Backing | null = null;
  /** The match that has the picture now, if any. */
  private match: OnPicture | null = null;
  private loop = 0;
  /** Whether the picture is laid out for thumbs. */
  private thumbs = false;

  constructor({ place, input, art, onAnswer }: GameScreenOptions) {
    this.input = input;
    this.screen = new StageScreen(place, () => this.refit());
    const backing = (): Backing => this.behind();
    this.host = new UiHost({ parent: place.host, input, art, poll: false, backing, onAnswer });
    this.pad = new TouchPad(place.host.ownerDocument, input, this.host.grid);
    place.host.insertBefore(this.pad.pane, this.host.glass);
    this.expose();
  }

  private expose(): void {
    const { screen, host, pad } = this;
    const handle: ScreenHandle = {
      get grid() {
        return screen.grid;
      },
      get picture() {
        return screen.picture;
      },
      get hots() {
        return host.hots;
      },
      get pad() {
        return pad.on ? pad.plan : null;
      },
    };
    (window as unknown as { __screen?: ScreenHandle }).__screen = handle;
  }

  /** What the thumbs cover when they play; nothing for keys and controllers. */
  get cover(): PadCover {
    const { w, h } = this.host.grid;
    return this.thumbs ? padCover(this.pad.plan, w, h) : FREE;
  }

  private get insets(): PictureInsets {
    return insetsOf(this.cover);
  }

  /** Show a screen of the interface on its own, and keep it moving until something else is shown. */
  open(screen: Screen): void {
    this.match = null;
    this.pad.show(false);
    // menus are the first player's
    this.handTo(0);
    this.host.show(screen);
    if (this.loop === 0) this.loop = requestAnimationFrame(this.turn);
  }

  /**
   * A match takes the picture and calls `paint` for every frame. `screen` is the interface over it.
   */
  hand(screen: Screen, onPicture: OnPicture): void {
    this.rest();
    this.match = onPicture;
    this.host.show(screen);
    this.refit();
  }

  /**
   * One frame of the match. `draw` gets a layer that writes the interface into the picture. What the
   * match draws after it stays in view, so no line of words hides the ball. With `above` there is no
   * such layer: cards, banners and menus lie over everything.
   */
  paint(draw: (words?: Layer) => void, above: boolean): void {
    const words = (): void => this.host.tick(performance.now());
    draw(above ? undefined : words);
    if (above) words();
    this.present();
  }

  private present(): void {
    this.screen.present();
    const thumbs = this.host.devices.hands.device === 'touch';
    if (thumbs !== this.thumbs) this.refit();
  }

  /** Two players take turns on one screen: buttons, stick and badges are this one's from now on. */
  handTo(player: PlayerIndex): void {
    this.host.handTo(player);
    this.pad.handTo(player);
  }

  /** The players can be steered now: whoever holds a phone gets stick and buttons for it. */
  steerable(on: boolean): void {
    this.pad.show(on && this.thumbs);
  }

  dispose(): void {
    this.rest();
    this.pad.dispose();
    this.host.destroy();
    this.screen.dispose();
  }

  private rest(): void {
    if (this.loop !== 0) cancelAnimationFrame(this.loop);
    this.loop = 0;
  }

  private readonly turn = (now: number): void => {
    this.loop = requestAnimationFrame(this.turn);
    this.host.feed(this.input.poll(0));
    // a press may have started the match, which draws its own frames
    if (this.loop === 0) return;
    this.screen.picture.pixels.fill(NIGHT);
    this.host.tick(now);
    this.present();
  };

  /** The page has another size, or touch controls have come or gone. */
  private refit(): void {
    // the very first picture comes before there is an interface
    if (!this.pad) return;
    const { picture, grid } = this.screen;
    this.host.resize();
    this.pad.fit(this.host.grid);
    this.thumbs = this.host.devices.hands.device === 'touch';
    this.match?.(picture, this.insets, grid);
  }

  private behind(): Backing {
    const { canvas, grid, picture } = this.screen;
    const { width: w, height: h, scale: zoom, dpr } = grid;
    const [css, held] = [zoom / dpr, this.backing];
    if (held?.surface.data !== picture.pixels || held.grid.zoom !== zoom || held.grid.css !== css) {
      const surface = new Surface(w, h, picture.pixels);
      this.backing = { canvas, surface, grid: { w, h, zoom, css } };
    }
    return this.backing!;
  }
}
