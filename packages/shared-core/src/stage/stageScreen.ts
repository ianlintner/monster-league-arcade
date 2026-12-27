/**
 * The canvas that shows the picture. It fills its parent, and one game pixel is a whole number of
 * device pixels: the canvas holds exactly the game pixels and the browser repeats each of them,
 * without smoothing. New sizes, rotation and moves to a screen with another pixel ratio are picked
 * up by themselves.
 */
import { fitPixelGrid, windowToPicture, type PixelGrid } from './pixelGrid';
import { Picture } from './picture';

/** What a page tells about the room around the picture, in CSS pixels. */
export interface StagePlace {
  readonly host: HTMLElement;
  /** Height at the bottom that touch controls cover. */
  readonly covered: () => number;
}

/** Follow the player's wish for less motion; returns how to stop following it. */
export function onReducedMotion(tell: (reduced: boolean) => void): () => void {
  const wish = window.matchMedia('(prefers-reduced-motion: reduce)');
  const follow = (): void => tell(wish.matches);
  follow();
  wish.addEventListener('change', follow);
  return () => wish.removeEventListener('change', follow);
}

export interface StageScreenOptions {
  /** Called with the new picture, right away and whenever the window changes. */
  readonly onFit: (grid: PixelGrid, picture: Picture) => void;
}

export class StageScreen {
  readonly canvas: HTMLCanvasElement;
  grid!: PixelGrid;
  picture!: Picture;
  private readonly context: CanvasRenderingContext2D;
  private readonly parent: HTMLElement;
  private readonly onFit: StageScreenOptions['onFit'];
  private readonly sizes: ResizeObserver | null;
  private image!: ImageData;

  constructor(parent: HTMLElement, options: StageScreenOptions) {
    this.parent = parent;
    this.onFit = options.onFit;
    this.canvas = parent.ownerDocument.createElement('canvas');
    this.canvas.dataset.testid = 'stage';
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      maxWidth: 'none',
      imageRendering: 'pixelated',
    });
    // The picture is written by hand on every frame: keep it in normal memory.
    this.context = this.canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
    parent.append(this.canvas);
    this.fit();
    window.addEventListener('resize', this.fit);
    this.sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(this.fit);
    this.sizes?.observe(parent);
  }

  /** Show the picture. */
  present(): void {
    this.context.putImageData(this.image, 0, 0);
  }

  /** The game pixel under a pointer event. */
  pixelAt(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    return windowToPicture(this.grid, event.clientX - box.left, event.clientY - box.top);
  }

  dispose(): void {
    window.removeEventListener('resize', this.fit);
    this.sizes?.disconnect();
    this.canvas.remove();
  }

  private readonly fit = (): void => {
    const { clientWidth, clientHeight } = this.parent;
    const grid = fitPixelGrid(clientWidth, clientHeight, window.devicePixelRatio || 1);
    const before = this.grid;
    const same = before && before.width === grid.width && before.height === grid.height;
    if (same && before.scale === grid.scale && before.dpr === grid.dpr) return;
    this.grid = grid;
    this.canvas.style.width = `${grid.cssWidth}px`;
    this.canvas.style.height = `${grid.cssHeight}px`;
    if (same) return;
    this.canvas.width = grid.width;
    this.canvas.height = grid.height;
    this.picture = new Picture(grid.width, grid.height);
    this.image = new ImageData(
      new Uint8ClampedArray(this.picture.pixels.buffer),
      grid.width,
      grid.height,
    );
    this.onFit(grid, this.picture);
  };
}
