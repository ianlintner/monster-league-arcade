/**
 * Game and interface read one input. The interface never takes a press from the game, a new screen
 * never hears one that was made before it came up, and none is lost or heard twice, whichever of the
 * two reads first and however seldom the game does.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Art } from './art';
import type { Screen, UiHost } from './host';
import { DEVICES, Game, LOOPS, type Loop } from './testGame';
import { testArt } from './testKit';
import type { Hot } from './ui';

let art: Art;
let game: Game;
beforeAll(() => {
  art = testArt();
});
afterEach(() => game.end());

const spot = (id: string): Hot => {
  const box = { x: 0, y: 0, w: 60, h: 60 };
  return { id, seen: box, box };
};
/** A screen that notes what it hears: presses by name, and pushes that are new to it. */
function listener(...targets: string[]): Screen & { heard: string[] } {
  const heard: string[] = [];
  let last = '';
  return {
    heard,
    draw: () => targets.map(spot),
    input: ({ pressed, x, y }) => {
      for (const b of ['A', 'B', 'C', 'START'] as const) if (pressed[b]) heard.push(b);
      const way = x > 0 ? 'right' : x < 0 ? 'left' : y > 0 ? 'down' : y < 0 ? 'up' : '';
      if (way && way !== last) heard.push(way);
      last = way;
    },
  };
}

describe('the game keeps its presses', () => {
  const HAPPENS: readonly (readonly [string, (host: UiHost) => void])[] = [
    ['a screen opens', (host) => host.show(listener())],
    ['the other player takes over', (host) => host.handTo(1)],
    ['a picture is drawn', (host) => host.tick(16)],
    ['the window changes', (host) => host.resize()],
    ['the interface is removed', (host) => host.destroy()],
  ];
  it.each(HAPPENS.flatMap(([what, act]) => DEVICES.map((by) => [what, by, act] as const)))(
    'when %s: %s',
    (_, by, happens) => {
      game = new Game(art);
      game.host.show(listener('A'));
      game.frame();
      game.press(by, 'A');
      happens(game.host);
      expect(game.input.poll(0).pressed.A, 'the next look of the game').toBe(true);
      expect(game.input.poll(0).pressed.A, 'and only once').toBe(false);
    },
  );

  it('also those of the player who takes over', () => {
    game = new Game(art);
    game.host.show(listener());
    game.frame();
    game.input.setKey('KeyX', true);
    game.host.handTo(1);
    game.host.tick(32);
    expect(game.input.poll(1).pressed.B).toBe(true);
  });

  it('for the interface never reads them itself', () => {
    game = new Game(art);
    const { host, input } = game;
    const reads = vi.spyOn(input, 'poll');
    host.show(listener('A'));
    host.tick(16);
    game.press('finger', 'A');
    host.tick(32);
    host.handTo(1);
    host.tick(48);
    host.show(listener());
    host.tick(64);
    host.destroy();
    expect(reads).not.toHaveBeenCalled();
  });
});

describe.each(LOOPS)('a game that %s, reading in every frame of %i', (...loop: Loop) => {
  const [, every] = loop;

  it('opens a screen that hears nothing from before, and everything from then on, once', () => {
    // at every place between two looks at the input
    for (let lead = 1; lead <= every + 1; lead++)
      for (let wait = 1; wait <= every + 1; wait++) {
        const at = `opened after ${lead} frames, pressed ${wait} later`;
        game?.end();
        game = new Game(art, ...loop);
        game.host.show(listener('C'));
        game.frame(lead);
        game.input.setKey('KeyJ', true);
        game.push('KeyD', true);
        game.finger('C');
        const next = listener();
        game.host.show(next);
        game.frame(wait);
        // the first picture is up: a press counts, a stick that was pushed before does not
        game.input.setKey('KeyK', true);
        game.frame(every);
        expect(next.heard, at).toEqual(['B']);
        game.frame(3 * every);
        game.push('KeyD', false);
        game.frame(every);
        game.push('KeyD', true);
        game.frame(2 * every);
        expect(next.heard, at).toEqual(['B', 'right']);
        expect(game.got.sort(), `${at}: the game gets them all`).toEqual(['A', 'B', 'C']);
      }
  });

  it('may open a screen for a press and hand that very press on', () => {
    game = new Game(art, ...loop);
    const [next, read] = [listener(), game.input.poll.bind(game.input)];
    let opened = 0;
    game.host.show(listener());
    game.frame(every + 1);
    vi.spyOn(game.input, 'poll').mockImplementation((player) => {
      const snap = read(player);
      if (snap.pressed.START && !opened++) game.host.show(next);
      return snap;
    });
    game.press('key', 'START');
    game.frame(4 * every);
    expect([opened, next.heard]).toEqual([1, []]);
    game.press('key', 'START');
    game.frame(2 * every);
    expect(next.heard).toEqual(['START']);
  });

  it('gives the screen to the other player without what he pressed before', () => {
    game = new Game(art, ...loop);
    const screen = listener();
    game.host.show(screen);
    game.frame(2);
    // it was not his turn, and nobody has read it
    game.input.setKey('KeyX', true);
    game.input.setKey('ArrowDown', true);
    game.host.handTo(1);
    game.player = 1;
    game.frame(every + 1);
    game.input.setKey('KeyZ', true);
    game.frame(2 * every);
    expect(screen.heard).toEqual(['A']);
    expect(game.got, 'the game gets both').toEqual(['B', 'A']);
  });

  it('loses no touch that is shorter than its look at the input', () => {
    for (let lead = 1; lead <= every + 1; lead++)
      for (const id of ['right', 'B']) {
        game?.end();
        game = new Game(art, ...loop);
        const screen = listener(id);
        game.host.show(screen);
        game.frame(every + lead);
        game.finger(id);
        game.finger(id, 'pointerup');
        game.frame(3 * every);
        expect(screen.heard, `${id} after ${lead}`).toEqual([id]);
        const rest = game.input.poll(0);
        expect([rest.x, rest.buttons.B], 'and it is let go').toEqual([0, false]);
      }
  });
});

it('is not heard for a picture during which the other player took over: it was not his yet', () => {
  // the end of a banner is noticed while drawing, and may give the ball to the others
  game = new Game(art);
  const screen = listener();
  let turn = false;
  screen.draw = () => {
    if (turn) {
      turn = false;
      game.player = 1;
      game.host.handTo(1);
    }
    return [];
  };
  game.host.show(screen);
  game.frame(2);
  turn = true;
  game.frame();
  game.input.setKey('KeyX', true);
  game.frame();
  game.input.setKey('KeyZ', true);
  game.frame();
  expect(screen.heard).toEqual(['A']);
  expect(game.got).toEqual(['B', 'A']);
});

it.each([
  ['the other player takes over', 1, 'ArrowRight', (host: UiHost) => host.handTo(1)],
  ['it is opened again', 0, 'KeyD', (host: UiHost, screen: Screen) => host.show(screen)],
] as const)(
  'a push is new to a screen when %s, also when the last one went the same way',
  (_, player, key, happens) => {
    game = new Game(art);
    const { host, input } = game;
    const screen = listener();
    host.show(screen);
    host.tick(16);
    input.setKey('KeyD', true);
    host.feed(input.poll(0));
    // after the look and before the picture of the same frame
    happens(host, screen);
    input.setKey('KeyD', false);
    host.tick(32);
    input.setKey(key, true);
    host.feed(input.poll(player));
    host.feed(input.poll(player));
    expect(screen.heard).toEqual(['right', 'right']);
  },
);

describe('a snapshot', () => {
  it('counts once when it is handed on again, and what is held stays held', () => {
    game = new Game(art);
    const { host, input } = game;
    const screen = listener();
    host.show(screen);
    host.tick(16);
    const ways: number[] = [];
    const { input: hear } = screen;
    screen.input = (snap, t) => (ways.push(snap.x), hear!(snap, t));
    input.setKey('KeyD', true);
    for (const key of ['KeyJ', 'KeyK']) {
      input.setKey(key, true);
      const snap = input.poll(0);
      for (let n = 0; n < 3; n++) host.feed(snap);
    }
    expect(screen.heard).toEqual(['A', 'right', 'B']);
    expect(ways).toEqual(Array(6).fill(1));
  });

  it('of each of two players counts, whoever was read first', () => {
    // on a screen that listens to both, like a pause menu
    game = new Game(art);
    const { host, input } = game;
    const screen = listener();
    host.show(screen);
    host.tick(16);
    input.setKey('KeyJ', true);
    input.setKey('KeyX', true);
    const both = [input.poll(1), input.poll(0)];
    for (let n = 0; n < 2; n++) both.forEach((snap) => host.feed(snap));
    expect(screen.heard).toEqual(['B', 'A']);
  });

  it('may be made by hand: it counts from the first picture on, a push after it was let go', () => {
    game = new Game(art);
    const { host } = game;
    const none = { A: false, B: false, C: false, START: false };
    const hand = (A: boolean, x: number): void =>
      host.feed({ x, y: 0, buttons: none, pressed: { ...none, A } });
    for (const first of ['fed', 'drawn']) {
      const screen = listener();
      hand(false, 1);
      host.show(screen);
      if (first === 'fed') hand(true, 1);
      host.tick(16);
      hand(false, 1);
      expect(screen.heard).toEqual([]);
      hand(true, 0);
      hand(true, 1);
      expect(screen.heard).toEqual(['A', 'A', 'right']);
    }
  });
});
