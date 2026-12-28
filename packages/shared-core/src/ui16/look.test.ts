import { beforeAll, describe, expect, it } from 'vitest';
import { ARENAS, FACTIONS } from '../factions/index';
import type { Art } from './art';
import { drawBanner, type BannerKind } from './banner';
import { onGrid } from './colors';
import { canWrite, capHeight, textWidth, wrap, wrapEven } from './font';
import { cached, drawFrame, drawPlaque } from './frame';
import { pickGrid } from './grid';
import { MENU_ART } from './menus';
import { HUD_ART } from './hud';
import { decodePng } from './png';
import { drawScoreBar } from './scorebar';
import { drawArenaSelect } from './arenaSelect';
import { drawTeamSelect } from './teamSelect';
import { drawMatchUp } from './matchup';
import { drawCaptain } from './scenery';
import { drawBust } from './tight';
import { Surface, bitmap, type Bitmap } from './surface';
import { TEAM_IDS, teamLook } from './teams';
import { SAMPLES, type Sample } from './testScreens';
import { TITLE_ART, drawTitleScreen } from './titleScreen';
import { PICTURES, WINDOWS, everyWindow, handsFor, sizeName, testArt, uiFor } from './testKit';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
});

/** Solid pixels only: a see-through shadow over the match is not a colour of ours. */
const offGrid = (s: { data: Uint32Array }): number =>
  s.data.reduce((n, c) => n + (c >>> 24 === 255 && !onGrid(c) ? 1 : 0), 0);

describe('the pixel grid', () => {
  it.each([
    [1366, 768, 1, 3, 456, 256],
    [1920, 1080, 1, 4, 480, 270],
    [390, 844, 3, 4, 293, 633],
    [844, 390, 3, 4, 633, 293],
    [2560, 1440, 1, 5, 512, 288],
  ])('gives %i x %i at %s a whole zoom of %i', (w, h, dpr, zoom, gw, gh) => {
    expect(pickGrid(w, h, dpr)).toEqual({ w: gw, h: gh, zoom, css: zoom / dpr });
  });

  it('covers every window, with 240 to 320 game pixels on the short side where a zoom allows it', () => {
    const bad: string[] = [];
    for (const size of [...WINDOWS, ...everyWindow(12)]) {
      const [w, h, dpr] = size;
      const g = pickGrid(w, h, dpr);
      const short = Math.min(g.w, g.h);
      const device = Math.min(Math.round(w * dpr), Math.round(h * dpr));
      const zooms = Array.from({ length: 40 }, (_, i) => Math.ceil(device / (i + 1)));
      const possible = zooms.some((lines) => lines >= 240 && lines <= 320);
      // every pixel of the screen, not of the page: zoomed out, one is wider than a CSS pixel
      const covered = g.w * g.zoom >= w * dpr - 0.5 && g.h * g.zoom >= h * dpr - 0.5;
      // between two zooms, as in windows of 360 to 470 pixels, it is the nearer one
      const good = possible ? short >= 240 && short <= 320 : short >= 190 && short <= 400;
      if (!Number.isInteger(g.zoom) || !covered || !good)
        bad.push(`${sizeName(size)}: ${g.w}x${g.h}`);
    }
    expect(bad.slice(0, 5), `${bad.length} faults`).toEqual([]);
  });

  it('keeps finished parts, but not without end while a window is dragged through many sizes', () => {
    const background = (n: number, painted: number[]): Bitmap =>
      cached(`size ${n}`, () => {
        painted.push(n);
        return bitmap(480, 270);
      });
    const first: number[] = [];
    for (let n = 0; n < 300; n++) background(n, first);
    expect(first).toHaveLength(300);
    const again: number[] = [];
    background(299, again);
    expect(again, 'the last one is still there').toEqual([]);
    for (let n = 299; n >= 0; n--) background(n, again);
    // 300 windows full of pixels are 156 MB; no more than 40 are kept
    expect((300 - again.length) * 480 * 270 * 4).toBeLessThan(40e6);
  });

  it('refuses to place a picture between two pixels or stretch a frame', () => {
    const s = new Surface(64, 64);
    expect(() => s.blit(new Surface(4, 4), 1.5, 2)).toThrow(/pixel grid/);
    expect(() => drawFrame(s, 0, 0, 50, 48)).toThrow(/whole number of tiles/);
  });
});

describe('colours', () => {
  it('keeps every screen on the console colour grid', () => {
    for (const size of WINDOWS.slice(0, 4)) {
      const ui = uiFor(size, art, handsFor(size));
      drawMatchUp(ui, { home: 'reapers', away: 'ghouls' }, 9);
      expect(offGrid(ui.s), `match-up ${sizeName(size)}`).toBe(0);
      drawTeamSelect(ui, { step: 'away', team: 'nightstalkers', taken: 'reapers', moved: 9 }, 9);
      expect(offGrid(ui.s), `team select ${sizeName(size)}`).toBe(0);
      drawArenaSelect(ui, 'ectoplasm-swamp');
      expect(offGrid(ui.s), `arena select ${sizeName(size)}`).toBe(0);
      drawTitleScreen(ui, 9);
      expect(offGrid(ui.s), `title ${sizeName(size)}`).toBe(0);
    }
  });

  it('keeps every painted picture on the grid, characters to 15 colours and captains to 150 pixels', async () => {
    expect(PICTURES.size).toBeGreaterThan(10);
    for (const [name, bytes] of PICTURES) {
      const pic = await decodePng(bytes);
      expect(offGrid(pic), name).toBe(0);
      if (name.startsWith('captain-')) expect(pic.h, name).toBe(150);
      else if (name !== 'title-reaper' && name !== 'title-vampire') continue;
      expect(new Set(pic.data.filter((c) => c !== 0)).size, name).toBeLessThanOrEqual(15);
    }
  });

  it('has a picture for everything a screen asks for, and ships none that nobody needs', () => {
    const asked = new Set([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
    for (const name of asked) expect(PICTURES.has(name), name).toBe(true);
    // the large crests are for a field or a scoreboard; no screen of the kit has room for them
    expect([...PICTURES.keys()].filter((name) => !asked.has(name))).toEqual(['crests-64']);
  });
});

describe('captains', () => {
  it.each(TEAM_IDS)('of the %s sink into the fog, with no straight edge below them', (team) => {
    const pic = art.get(teamLook(team).captain)!;
    /** Pixels in four rows of a picture. */
    const solid = (p: Bitmap, y: number): number =>
      p.data.slice(y * p.w, (y + 4) * p.w).filter((c) => c !== 0).length;
    for (const right of [false, true])
      for (const rows of [pic.h, 90]) {
        const ui = uiFor([1366, 768, 1], art);
        const ways: Record<string, () => void> = {
          captain: () => drawCaptain(ui, team, 20, 5, 5 + rows, right),
          bust: () => drawBust(ui, team, { x: 0, y: 5, w: ui.w, h: rows }, right),
        };
        for (const [name, draw] of Object.entries(ways)) {
          ui.s.clear();
          draw();
          // what is left of him, from his lower end upwards
          const left = [4, 8, 12, 16, 20].map(
            (up) => solid(ui.s, 5 + rows - up) / solid(pic, rows - up),
          );
          const at = `${name}, ${rows} rows, ${right}`;
          expect(left, at).toEqual([...new Set(left)].sort((a, b) => a - b));
          expect([left[0]! < 0.25, left[4]], at).toEqual([true, 1]);
          expect(solid(ui.s, 5 + rows), at).toBe(0);
        }
      }
  });
});

describe('letters', () => {
  it('can write every team, star, arena and hazard without a question mark', () => {
    const texts = [
      ...TEAM_IDS.map((id) => teamLook(id).name),
      ...FACTIONS.flatMap((f) => [f.species, ...f.stars.map((p) => `${p.position} ${p.name}`)]),
      ...ARENAS.flatMap((a) => [a.name, a.description, ...a.hazards]),
      'Ærø Ødegård, Zoë Müller-Weiß & Łukasz? No: "Çelik" (3–1)!'.replace('Ł', 'L'),
      '0123456789 +-%:./#',
    ];
    for (const font of ['small', 'text'] as const)
      for (const text of texts) expect(canWrite(font, text), `${font}: ${text}`).toBe(true);
    for (const id of TEAM_IDS) expect(canWrite('head', teamLook(id).name)).toBe(true);
  });

  it('is at least 8 pixels tall, with a 16 pixel headline font', () => {
    expect(capHeight('small')).toBe(8);
    expect(capHeight('text')).toBeGreaterThanOrEqual(8);
    expect(capHeight('head')).toBe(16);
    expect(capHeight('mega')).toBe(32);
  });

  it('breaks lines between words and never loses one', () => {
    const text = 'HUNT THE NECRO-REF; SLAY HIM AND THE DEMON REF FLAGS YOU';
    const lines = wrap('small', text, 120);
    expect(lines.join(' ')).toBe(text);
    for (const l of lines) expect(textWidth('small', l)).toBeLessThanOrEqual(120);
    expect(wrap('small', 'FLEA-FLICKER FRIGHT', 63)).toEqual(['FLEA-', 'FLICKER', 'FRIGHT']);
  });

  it('spreads words evenly, so none stands alone on the last line', () => {
    const text = 'TOMBSTONE OBSTACLES • OPEN GRAVE PITS • JACK-O-LANTERN LANDMINES';
    const width = textWidth('text', text) - 8;
    expect(wrap('text', text, width).at(-1)).toBe('LANDMINES');
    const lines = wrapEven('text', text, width).map((l) => textWidth('text', l));
    expect(lines).toHaveLength(2);
    expect(Math.min(...lines) / Math.max(...lines)).toBeGreaterThan(0.75);
    expect(wrapEven('text', 'ONE LINE', 200)).toEqual(['ONE LINE']);
  });

  it('splits the name of every team in the registry into a place and a nickname', () => {
    for (const { id, name } of FACTIONS) {
      const { place, nick } = teamLook(id);
      expect(`${place} ${nick}`).toBe(name.toUpperCase());
    }
    expect(teamLook('deadskins')).toMatchObject({ place: 'FESTER VALLEY', nick: 'STIFFS' });
  });
});

describe('score bar', () => {
  it('fits every window, at most 26 pixels tall, with its longest text', () => {
    for (const size of WINDOWS) {
      const ui = uiFor(size, art, handsFor(size));
      const name = sizeName(size);
      const sides = {
        home: { team: 'reapers', score: 42 },
        away: { team: 'nightstalkers', score: 38 },
      } as const;
      const hockey = drawScoreBar(ui, {
        ...sides,
        period: '3RD',
        clock: '19:59',
        tab: 'POWER PLAY',
      });
      expect(hockey.w, name).toBeLessThanOrEqual(ui.w);
      ui.s.clear();
      const box = drawScoreBar(ui, {
        ...sides,
        ball: 'away',
        period: '4TH',
        clock: '12:47',
        tab: '4TH & INCHES',
      });
      expect(box.h, name).toBeLessThanOrEqual(26);
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w, name).toBeLessThanOrEqual(ui.w);
      // nothing is drawn below it: the rest of the picture stays free
      const below = ui.s.data.subarray((box.y + box.h + 3) * ui.w);
      expect(
        below.every((c) => c === 0),
        name,
      ).toBe(true);
    }
  });
});

describe('banners', () => {
  const kinds: BannerKind[] = [
    ...(['kickoff', 'touchdown', 'goal', 'firstDown', 'fumble', 'casualty'] as const),
    ...(['penalty', 'trick'] as const),
  ];
  const inked = (kind: BannerKind, t: number): number[] => {
    const ui = uiFor(WINDOWS[0]!, art);
    const shown = drawBanner(ui, { kind, team: 'ghouls', line: 'SALEM BAYOU GHOULS 21 - 20' }, t);
    const solid: number[] = [];
    ui.s.data.forEach((c, i) => c >>> 24 === 255 && solid.push(i));
    return shown ? solid : [];
  };

  it.each(kinds)('%s slides in, holds and leaves by itself', (kind) => {
    const early = inked(kind, 0.05).length;
    const held = inked(kind, 1).length;
    expect(held).toBeGreaterThan(6000);
    expect(early).toBeLessThan(held);
    expect(inked(kind, 5)).toEqual([]);
  });

  it('draws plates of any size without a gap in the rim', () => {
    const s = new Surface(60, 30);
    drawPlaque(s, 2, 2, 41, 17);
    for (let x = 6; x < 38; x++) expect(s.get(x, 2)).not.toBe(0);
  });
});

describe('less motion', () => {
  /** The picture `t` seconds after a screen opened. */
  const picture = (sample: Sample, t: number, calm: boolean): Uint32Array => {
    const ui = uiFor(WINDOWS[0]!, art, undefined, { calm });
    sample.draw(ui, t);
    return ui.s.data;
  };
  const same = (a: Uint32Array, b: Uint32Array): boolean => a.every((c, i) => c === b[i]);

  it.each(SAMPLES.map((s) => [s.name, s] as const))(
    '%s stands still from the first moment on for players who asked for it',
    (_, sample) => {
      const rest = picture(sample, 1.2, true);
      for (const t of [0, 0.05, 0.3, 0.8])
        expect(same(picture(sample, t, true), rest), `${t}`).toBe(true);
    },
  );

  it('is a wish, not the rule: without it the same screens move', () => {
    const still = SAMPLES.filter((s) => same(picture(s, 0.05, false), picture(s, 1.2, false)));
    // the score bar never moves, and choosing an arena has nothing that does
    const never = still.map((s) => s.name).filter((name) => !/^(score bar|arena)/.test(name));
    expect(never).toEqual([]);
  });
});
