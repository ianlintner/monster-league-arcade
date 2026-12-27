/** A still picture of a field under the interface, on the same pixel grid. Workshop only. */
import type { Grid } from '@monster-league/shared-core/ui16';
import nearUrl from '../../lab/field-near.png';
import tallUrl from '../../lab/field-tall.png';
import wideUrl from '../../lab/field-wide.png';

export class FieldPicture {
  private readonly canvas: HTMLCanvasElement;
  private readonly pictures: Record<'near' | 'wide' | 'tall', HTMLImageElement>;
  private drawn = '';

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'field';
    this.canvas.setAttribute('aria-hidden', 'true');
    parent.append(this.canvas);
    const load = (url: string): HTMLImageElement => {
      const img = new Image();
      img.onload = () => (this.drawn = '');
      img.src = url;
      return img;
    };
    this.pictures = { near: load(nearUrl), wide: load(wideUrl), tall: load(tallUrl) };
  }

  show(on: boolean): void {
    this.canvas.hidden = !on;
  }

  fit(grid: Grid): void {
    const key = `${grid.w}x${grid.h}`;
    if (this.drawn === key) return;
    const { near, wide, tall } = this.pictures;
    const img = grid.h > grid.w ? tall : grid.w > near.naturalWidth ? wide : near;
    if (!img.complete || !img.naturalWidth) return;
    this.drawn = key;
    this.canvas.width = grid.w;
    this.canvas.height = grid.h;
    this.canvas.style.width = `${grid.w * grid.css}px`;
    this.canvas.style.height = `${grid.h * grid.css}px`;
    const ctx = this.canvas.getContext('2d')!;
    ctx.fillStyle = '#102410';
    ctx.fillRect(0, 0, grid.w, grid.h);
    ctx.drawImage(img, Math.floor((grid.w - img.naturalWidth) / 2), 0);
  }
}
