/**
 * Which touches the interface takes. Over a match that goes on it has only those on its targets: a
 * finger beside them steers the game below. A menu has the whole window. That a browser sees the
 * pane the same way is for `e2e/lab/phone.spec.ts`.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Art } from './art';
import type { Screen } from './host';
import { HUD_ART, MatchHud } from './hud';
import { Game } from './testGame';
import { WINDOWS, sizeName, testArt, unseen } from './testKit';
import { BAR } from './testScreens';
import { pick, type Hot } from './ui';

let art: Art;
let game: Game;
const { innerWidth, innerHeight, devicePixelRatio } = window;
beforeAll(async () => {
  art = testArt();
  await art.load(HUD_ART);
});
afterEach(() => {
  game.end();
  Object.assign(window, { innerWidth, innerHeight, devicePixelRatio });
});

type Test = (x: number, y: number) => boolean;
/** Tells whether the pane lies over a point of the window, in CSS pixels. */
function pane(): Test {
  const cut = game.host.glass.style.clipPath;
  if (cut === 'none') return () => true;
  expect(cut).toMatch(/^path\("M0 0z(M[\d.]+ [\d.]+h[\d.]+v[\d.]+h-[\d.]+z)*"\)$/);
  const pieces = [...cut.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)/g)].map((m) =>
    m.slice(1).map(Number),
  ) as [number, number, number, number][];
  return (x, y) => pieces.some(([l, t, w, h]) => x >= l && y >= t && x < l + w && y < t + h);
}
const covers: Test = (x, y) => pane()(x, y);

/** The points of the window at which the pane is not what the targets say. */
function wrong(): string[] {
  const { grid, hots } = game.host;
  const [out, there] = [[] as string[], pane()];
  for (let y = 0.5; y < grid.h; y += 5)
    for (let x = 0.5; x < grid.w; x += 5) {
      const id = pick(hots, x, y);
      if (there(x * grid.css, y * grid.css) !== (id !== null)) out.push(`${x}, ${y}: ${id}`);
    }
  return out;
}

const target = (id: string, x: number, y: number): Hot => ({
  id,
  seen: { x, y, w: 20, h: 10 },
  box: { x: x - 5, y: y - 10, w: 30, h: 30 },
});

describe('the pane that takes the touches', () => {
  it('lies over the picture, which takes none', () => {
    game = new Game(art);
    const { canvas, glass } = game.host;
    expect(canvas.style.pointerEvents).toBe('none');
    expect(canvas.nextElementSibling).toBe(glass);
    expect(glass.style.touchAction).toBe('none');
    expect(glass.getAttribute('aria-hidden')).toBe('true');
  });

  it('is there for the targets only while the screen lies over a game', () => {
    game = new Game(art);
    let hots = [target('A', 40, 40), target('B', 90, 80)];
    const screen = { over: true, draw: () => hots };
    game.host.show(screen);
    expect(covers(1, 1), 'nothing goes through before the first picture').toBe(true);
    game.frame();
    expect(wrong()).toEqual([]);
    const { css } = game.host.grid;
    expect([covers(41 * css, 41 * css), covers(36 * css, 31 * css)]).toEqual([true, true]);
    expect(covers(70 * css, 41 * css)).toBe(false);
    hots = [target('A', 40, 90)];
    game.frame();
    expect(wrong(), 'it goes with them').toEqual([]);
    hots = [];
    game.frame();
    expect(wrong(), 'and is gone when there are none').toEqual([]);
    screen.over = false;
    game.frame();
    expect(covers(1, 1)).toBe(true);
  });

  it('is the whole window for the screen that follows a match', () => {
    game = new Game(art);
    game.host.show({ over: true, draw: () => [target('A', 40, 40)] });
    game.frame();
    expect(covers(1, 1)).toBe(false);
    const menu: Screen = { draw: () => [] };
    game.host.show(menu);
    expect(covers(1, 1)).toBe(true);
    game.frame();
    expect(covers(1, 1)).toBe(true);
  });

  it('leaves the field to the match, and has it all while the match is paused', () => {
    for (const [w, h, dpr] of WINDOWS) {
      Object.assign(window, { innerWidth: w, innerHeight: h, devicePixelRatio: dpr });
      game?.end();
      game = new Game(art);
      const hud = new MatchHud({ bar: () => BAR });
      const draw = hud.draw.bind(hud);
      hud.draw = (ui, t, dt) => unseen(ui, () => draw(ui, t, dt));
      game.host.show(hud);
      game.frame(2);
      const size = sizeName([w, h, dpr]);
      expect(game.host.hots.map((t) => t.id)).toEqual(['START']);
      expect(wrong(), size).toEqual([]);
      expect(covers(w / 2, h / 2), `${size}: the middle of the field`).toBe(false);
      const cards = ['DIVE', 'SWEEP', 'BOMB', 'PUNT'];
      hud.callPlay({
        plays: cards.map((title) => ({ id: title, card: { title, tag: 'RUN' } })),
        tricks: () => [],
        tricksLeft: () => 0,
        onPlay: () => undefined,
        onTrick: () => true,
      });
      // while the cards come up, and when they stand
      for (let f = 0; f < 40; f++) {
        game.frame();
        if (f < 25 && f % 6) continue;
        expect(wrong(), `${size}, picture ${f}`).toEqual([]);
      }
      expect(game.host.hots.map((t) => t.id)).toEqual(expect.arrayContaining(['A', 'B', 'C']));
      hud.pause(true);
      game.frame();
      expect(covers(1, 1) && covers(w - 1, h - 1), `${size}: a menu`).toBe(true);
      hud.pause(false);
      game.frame();
      expect(wrong(), `${size}: on again`).toEqual([]);
    }
  });
});
