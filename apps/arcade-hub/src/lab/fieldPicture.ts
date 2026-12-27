/** A still picture of the chosen arena under the interface, on the same pixel grid. Workshop only. */
import type { ArenaId } from '@monster-league/shared-core';
import type { Grid } from '@monster-league/shared-core/ui16';

/** Addresses of `lab/field-<arena>-<shape>.png`. */
const FILES = import.meta.glob<string>('../../lab/field-*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** The three shapes each arena is painted in, smallest first. */
const SHAPES = [
  { shape: 'near', w: 512, h: 288 },
  { shape: 'wide', w: 704, h: 320 },
  { shape: 'tall', w: 320, h: 704 },
] as const;

/** Name of the picture for a window: the first one that fills it, else the one for its direction. */
export function fieldName(arena: ArenaId, { w, h }: Pick<Grid, 'w' | 'h'>): string {
  const fills = SHAPES.find((s) => s.w >= w && s.h >= h);
  return `field-${arena}-${fills?.shape ?? (h > w ? 'tall' : 'wide')}`;
}

export class FieldPicture {
  private readonly canvas: HTMLCanvasElement;
  private readonly pictures = new Map<string, HTMLImageElement>();
  private arena: ArenaId | null = null;
  private drawn = '';

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'field';
    this.canvas.dataset.testid = 'field';
    this.canvas.setAttribute('aria-hidden', 'true');
    parent.append(this.canvas);
  }

  /** The arena of the match, or null for screens that cover everything. */
  show(arena: ArenaId | null): void {
    this.canvas.hidden = arena === null;
    this.arena = arena;
  }

  /** Begin to load the field of an arena that comes next. */
  prepare(arena: ArenaId, grid: Grid): void {
    this.picture(fieldName(arena, grid));
  }

  /** Resolves when the field for this window is drawn, or cannot be had. */
  async ready(grid: Grid): Promise<void> {
    if (!this.arena) return;
    await this.picture(fieldName(this.arena, grid))
      .decode()
      .catch(() => undefined);
    this.fit(grid);
  }

  fit(grid: Grid): void {
    if (!this.arena) return;
    const name = fieldName(this.arena, grid);
    const key = `${name} ${grid.w}x${grid.h}`;
    if (this.drawn === key) return;
    const img = this.picture(name);
    if (!img.complete || !img.naturalWidth) {
      img.onload = () => this.fit(grid);
      return;
    }
    this.drawn = key;
    this.canvas.dataset.picture = name;
    this.canvas.width = grid.w;
    this.canvas.height = grid.h;
    this.canvas.style.width = `${grid.w * grid.css}px`;
    this.canvas.style.height = `${grid.h * grid.css}px`;
    const ctx = this.canvas.getContext('2d')!;
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, grid.w, grid.h);
    ctx.drawImage(img, Math.floor((grid.w - img.naturalWidth) / 2), 0);
  }

  private picture(name: string): HTMLImageElement {
    let img = this.pictures.get(name);
    if (!img) {
      img = new Image();
      img.src = FILES[`../../lab/${name}.png`]!;
      this.pictures.set(name, img);
    }
    return img;
  }
}
