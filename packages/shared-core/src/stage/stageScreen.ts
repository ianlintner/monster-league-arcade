/**
 * The canvas that shows the picture. It has exactly as many pixels as the window has device
 * pixels, and every game pixel is drawn on it as a square of whole device pixels. The browser never
 * scales anything: at odd pixel ratios it would round, and one line in the middle of the picture
 * would come out thinner than the others.
 */
import { deviceLength, fitDevicePixels, windowToPicture, type PixelGrid } from './pixelGrid';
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

/** A question to the page that costs too much for every frame: asked again twice a second. */
export function seldom<T>(ask: () => T, seconds = 0.5): () => T {
  let answer: { value: T; until: number } | null = null;
  return () => {
    const now = performance.now();
    if (!answer || now >= answer.until) answer = { value: ask(), until: now + seconds * 1000 };
    return answer.value;
  };
}

/**
 * Called with the picture right away, and again whenever the window changes or touch controls
 * appear. `covered` is how many rows at the bottom lie under them.
 */
export type OnFit = (picture: Picture, covered: number, grid: PixelGrid) => void;

export class StageScreen {
  readonly canvas: HTMLCanvasElement;
  grid!: PixelGrid;
  picture!: Picture;
  private readonly context: CanvasRenderingContext2D;
  /** The picture at its own size, one canvas pixel per game pixel. */
  private readonly small: CanvasRenderingContext2D;
  private readonly host: HTMLElement;
  private readonly onFit: OnFit;
  private readonly sizes: ResizeObserver | null;
  private readonly covered: () => number;
  private coveredRows = 0;
  private image!: ImageData;
  /** Size of the window in device pixels as the browser reports it. */
  private reported: ResizeObserverSize | undefined;

  constructor({ host, covered }: StagePlace, onFit: OnFit) {
    this.host = host;
    this.onFit = onFit;
    this.covered = seldom(covered);
    const { ownerDocument: page } = host;
    this.canvas = page.createElement('canvas');
    this.canvas.dataset.testid = 'stage';
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      display: 'block',
      imageRendering: 'pixelated',
    });
    this.context = this.canvas.getContext('2d', { alpha: false })!;
    // The picture is written by hand on every frame: keep it in normal memory.
    const small = page.createElement('canvas');
    this.small = small.getContext('2d', { alpha: false, willReadFrequently: true })!;
    host.append(this.canvas);
    this.fit();
    window.addEventListener('resize', this.fit);
    this.sizes = this.watchSize();
  }

  /** Show the picture. */
  present(): void {
    const { small, context, grid } = this;
    small.putImageData(this.image, 0, 0);
    context.drawImage(small.canvas, 0, 0, grid.width * grid.scale, grid.height * grid.scale);
    const covered = this.rowsCovered();
    if (covered === this.coveredRows) return;
    this.coveredRows = covered;
    this.onFit(this.picture, covered, grid);
  }

  private rowsCovered(): number {
    return Math.round((this.covered() * this.grid.dpr) / this.grid.scale);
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

  /** Have the browser tell the exact number of device pixels, where it can. */
  private watchSize(): ResizeObserver | null {
    if (typeof ResizeObserver === 'undefined') return null;
    const sizes = new ResizeObserver((entries) => {
      this.reported = entries.at(-1)?.devicePixelContentBoxSize?.[0];
      this.fit();
    });
    try {
      sizes.observe(this.host, { box: 'device-pixel-content-box' });
    } catch {
      sizes.observe(this.host);
    }
    return sizes;
  }

  private readonly fit = (): void => {
    const { canvas, host, reported } = this;
    const ratio = window.devicePixelRatio || 1;
    const box = host.getBoundingClientRect();
    const width = deviceLength(box.width, ratio, reported?.inlineSize);
    const height = deviceLength(box.height, ratio, reported?.blockSize);
    const sized = canvas.width === width && canvas.height === height;
    if (this.grid && sized && this.grid.dpr === ratio) return;
    if (!sized) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas.style.width = `${width / ratio}px`;
    canvas.style.height = `${height / ratio}px`;
    this.context.imageSmoothingEnabled = false;
    const grid = fitDevicePixels(width, height, ratio);
    const same = this.grid?.width === grid.width && this.grid.height === grid.height;
    this.grid = grid;
    if (same) {
      this.present();
      return;
    }
    this.small.canvas.width = grid.width;
    this.small.canvas.height = grid.height;
    this.picture = new Picture(grid.width, grid.height);
    const bytes = new Uint8ClampedArray(this.picture.pixels.buffer);
    this.image = new ImageData(bytes, grid.width, grid.height);
    this.coveredRows = this.rowsCovered();
    this.onFit(this.picture, this.coveredRows, grid);
  };
}
