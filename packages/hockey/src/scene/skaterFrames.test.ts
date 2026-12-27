import { describe, expect, it } from 'vitest';
import atlasFile from '../../../../public/assets/atlas.json';
import { SHEET_COLS, skaterCell } from './skaterFrames';

interface Animation {
  name: string;
  firstRow: number;
  rows: number;
  frames: number;
}
const atlas: {
  sprites: { cols: number; animations: Animation[]; run_8dir_order: string[] };
} = atlasFile;

/** What the atlas says is drawn in a cell, or null for a blank one. */
function drawn(cell: number): { name: string; row: number } | null {
  const row = Math.floor(cell / atlas.sprites.cols);
  const col = cell % atlas.sprites.cols;
  const a = atlas.sprites.animations.find((x) => row >= x.firstRow && row < x.firstRow + x.rows);
  return a && col < a.frames ? { name: a.name, row: row - a.firstRow } : null;
}

const skater = (vx: number, vy: number, role = 0) => ({ role, vx, vy });

describe('hockey skater frames', () => {
  it('never picks a blank cell, so nobody blinks out of the picture', () => {
    expect(SHEET_COLS).toBe(atlas.sprites.cols);
    for (let i = 0; i < 48; i++) {
      const time = i / 8;
      expect(drawn(skaterCell(skater(0, 0), time, false))?.name).toBe('idle_stance');
      expect(drawn(skaterCell(skater(0, 0, 3), time, false))?.name).toBe('idle_stance');
      for (let deg = 0; deg < 360; deg += 15) {
        const v = skater(
          20 * Math.cos((deg * Math.PI) / 180),
          20 * Math.sin((deg * Math.PI) / 180),
        );
        expect(drawn(skaterCell(v, time, false))?.name).toBe('run_8dir');
      }
    }
  });

  it('faces the way the skater is going (screen down is +y)', () => {
    const facing = (vx: number, vy: number) =>
      atlas.sprites.run_8dir_order[drawn(skaterCell(skater(vx, vy), 0, false))!.row];
    expect([facing(9, 0), facing(9, 9), facing(0, 9), facing(-9, 9)]).toEqual([
      'E',
      'SE',
      'S',
      'SW',
    ]);
    expect([facing(-9, 0), facing(-9, -9), facing(0, -9), facing(9, -9)]).toEqual([
      'W',
      'NW',
      'N',
      'NE',
    ]);
  });

  it('holds still for reduced motion', () => {
    const cells = [0, 0.2, 0.5, 1.3].map((t) => skaterCell(skater(9, 0), t, true));
    expect(new Set(cells).size).toBe(1);
  });
});
