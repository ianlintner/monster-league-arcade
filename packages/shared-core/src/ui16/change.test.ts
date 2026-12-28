/**
 * Lists change while somebody is pressing: a trick is no longer on offer, a line of the pause menu goes.
 * A press is for what the picture showed when it was made. When that is gone it does nothing, and it
 * never does what has moved into the place. Key, pad and finger, through the real host and input.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Art } from './art';
import type { Choice } from './cards';
import { HUD_ART, MatchHud, type PauseItem } from './hud';
import { TeamSelectScreen } from './menus';
import { DEVICES, Game, LOOPS, ORDERS, type Loop } from './testGame';
import { testArt, uiFor } from './testKit';
import { BAR } from './testScreens';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load(HUD_ART);
});

const NAMES = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH'];
const play = (id: string): Choice => ({ id, card: { title: id, tag: 'RUN' } });
const trick = (id: string, state: 'free' | 'set' | 'used' = 'free'): Choice => ({
  id,
  card: { title: id, tag: '', trick: { icon: 1, blurb: 'Boom.', state } },
});

let list: Choice[];
let lines: PauseItem[];
let game: Game;
let hud: MatchHud;
/** Everything that was done, by its name. */
let done: string[];
let answer: () => true | string;

/** A match with a play call in this loop; `tricks` shows the page of tricks. */
function open(loop: Loop, tricks: boolean): void {
  game = new Game(art, ...loop);
  hud = new MatchHud({ bar: () => BAR, pauseItems: lines });
  game.host.show(hud);
  const [plays, others] = tricks ? [[play('dive')], () => list] : [list, () => []];
  hud.callPlay({
    plays,
    tricks: others,
    tricksLeft: () => list.length,
    onPlay: (id) => void done.push(id),
    onTrick: (id) => (done.push(id), answer()),
  });
  if (tricks) {
    game.frame(8);
    game.push('KeyS', true);
    game.frame(8);
    game.push('KeyS', false);
  }
  game.frame(40);
}
const drop = (id: string): void =>
  void list.splice(
    list.findIndex((c) => c.id === id),
    1,
  );

beforeEach(() => {
  done = [];
  answer = () => true;
  lines = ['RESTART', 'QUIT'].map((label) => ({ label, run: () => void done.push(label) }));
});
afterEach(() => game.end());

const KINDS = [
  ['a play', false, play],
  ['a dirty trick', true, trick],
] as const;
const CASES = KINDS.flatMap(([what, tricks, make]) =>
  DEVICES.map((by) => [what, by, tricks, make] as const),
);

describe.each(CASES)('%s by %s', (_, by, tricks, make) => {
  beforeEach(() => {
    list = NAMES.map((id) => make(id));
  });

  it.each(LOOPS)('is refused when it is gone: a game that %s, every %i', (...loop: Loop) => {
    open(loop, tricks);
    game.press(by, 'A');
    drop('FIRST');
    game.frame(12);
    expect(done, 'what moved up in its place was not meant').toEqual([]);
    game.frame(20);
    game.press(by, 'A');
    game.frame(5);
    expect(done, 'by now it has been there for a while').toEqual(['SECOND']);
  });

  it.each(LOOPS)('is itself, wherever it has moved: a game that %s, every %i', (...loop: Loop) => {
    open(loop, tricks);
    game.press(by, 'B');
    drop('FIRST');
    game.frame(12);
    expect(done).toEqual(['SECOND']);
    if (tricks) expect(hud.news(), 'and that card turns to gold').toMatch(/^Second is /);
  });

  it.each(LOOPS)(
    'is nothing once its card has left the page: a game that %s, every %i',
    (...loop: Loop) => {
      list = ['ZERO', 'ONE', 'TWO', ...NAMES].map((id) => make(id));
      open(loop, tricks);
      game.push('KeyD', true);
      game.frame(8);
      game.push('KeyD', false);
      game.frame(30);
      // FIRST goes from the head of the second page to the end of the page before
      game.press(by, 'A');
      drop('ZERO');
      game.frame(12);
      expect(['', 'FIRST'], 'not what has moved up').toContain(done.join());
      if (loop[0] !== ORDERS[0]) expect(done, 'a picture has shown it gone').toEqual([]);
    },
  );

  it('still counts when its page was turned and the shorter list has brought it back', () => {
    list.pop();
    open([ORDERS[1], 1], tricks);
    // heard after the picture: the last page comes up, with FOURTH alone
    game.push('KeyA', true);
    game.frame();
    game.press(by, 'B');
    drop('FIRST');
    game.frame(3);
    expect(done).toEqual(['SECOND']);
  });

  it('gives a thumb time to see what has moved up by itself', () => {
    open(LOOPS[0]!, tricks);
    drop('FIRST');
    game.frame();
    const wait = [0, 5, 10, 15, 20, 25].map((frames) => {
      list = NAMES.map((id) => make(id));
      game.end();
      done = [];
      open(LOOPS[0]!, tricks);
      drop('FIRST');
      game.frame(frames + 1);
      const target = game.host.hots.some((h) => h.id === 'A');
      if (by !== 'finger' || target) game.press(by, 'A');
      game.frame(2);
      expect(done.length > 0, `a target only where a touch counts: ${frames}`).toBe(target);
      return done.join();
    });
    expect(wait).toEqual(['', '', '', '', 'SECOND', 'SECOND']);
  });

  it('gives it time for a card that has come up beside the others, too', () => {
    list = list.slice(0, 2);
    open(LOOPS[0]!, tricks);
    list.push(make('LATE'));
    game.frame(2);
    expect(game.host.hots.map((h) => h.id)).not.toContain('C');
    if (by !== 'finger') game.press(by, 'C');
    game.frame(20);
    expect(done).toEqual([]);
    game.press(by, 'C');
    game.frame(2);
    expect(done).toEqual(['LATE']);
  });

  it('stays in gold when it leaves the list as soon as it is chosen', () => {
    open(LOOPS[0]!, tricks);
    game.press(by, 'B');
    const [ui, gold] = [uiFor([1366, 768, 1], art), new Set<string>()];
    for (let f = 0; f < 18; f++) {
      game.frame();
      if (!f) ['SECOND', 'FIRST'].forEach(drop);
      ui.s.notes = [];
      hud.draw(ui, 0, 0);
      const titles = ui.s.notes.filter((n) => NAMES.includes(n.text));
      const top = Math.min(...titles.map((n) => n.y));
      // the golden one stands out while the others are at rest or on their way down
      for (const n of titles) if (n.y === top) gold.add(n.text);
      expect(titles.map((n) => n.text).every((t) => NAMES.indexOf(t) < 3)).toBe(true);
      if (!tricks) continue;
      expect(hud.news()).toMatch(/^Second is /);
      const used = ui.s.notes.filter((n) => n.text === 'USED');
      expect(used, 'the other one has only gone').toHaveLength(1);
    }
    expect([done, [...gold]]).toEqual([['SECOND'], ['SECOND']]);
  });
});

describe('a dirty trick', () => {
  beforeEach(() => {
    list = NAMES.map((id) => trick(id));
  });

  it.each(DEVICES)('is not taken back by a press that was to set it: %s', (by) => {
    open(LOOPS[0]!, true);
    game.press(by, 'A');
    list[0] = trick('FIRST', 'set');
    game.frame(3);
    expect(done).toEqual([]);
  });

  it.each(DEVICES)('that was just set by itself takes no press of a thumb on its way: %s', (by) => {
    const pressed = (after: number): string => {
      game?.end();
      done = [];
      list = NAMES.map((id) => trick(id));
      open(LOOPS[0]!, true);
      list[0] = trick('FIRST', 'set');
      game.frame(after);
      const target = game.host.hots.some((h) => h.id === 'A');
      if (target || by !== 'finger') game.press(by, 'A');
      game.frame(2);
      expect(done.length > 0, 'a target only where a touch counts').toBe(target);
      return done.join();
    };
    expect([1, 10, 25].map(pressed)).toEqual(['', '', 'FIRST']);
  });

  it('that left the list when it was used is said to be used', () => {
    open(LOOPS[0]!, true);
    answer = () => (drop('FIRST'), true);
    game.press('key', 'A');
    game.frame(2);
    expect(hud.news()).toBe('First is used.');
  });

  it('is refused by its name, not by its place', () => {
    open(LOOPS[0]!, true);
    answer = () => 'NOT NOW';
    game.press('key', 'B');
    game.frame(2);
    drop('FIRST');
    game.frame(2);
    expect(hud.news()).toBe('Second is refused: not now.');
  });
});

describe('the pause menu', () => {
  beforeEach(() => {
    list = NAMES.map((id) => play(id));
  });
  const pause = (loop: Loop = LOOPS[0]!): void => {
    open(loop, false);
    hud.pause(true);
    game.frame(6);
  };
  /** One line on. */
  const down = (): void => {
    game.push('KeyS', true);
    game.frame(5);
    game.push('KeyS', false);
    game.frame(5);
  };

  it.each(LOOPS)(
    'does nothing for a line that is gone: a game that %s, every %i',
    (...loop: Loop) => {
      pause(loop);
      down();
      expect(game.words).toContain('Restart, 2 of 3.');
      game.press('key', 'A');
      lines.shift();
      game.frame(12);
      expect([done, hud.paused]).toEqual([[], true]);
      expect(game.words, 'the first line harms nobody').toContain('Resume, 1 of 2.');
      game.press('key', 'A');
      game.frame(5);
      expect([done, hud.paused]).toEqual([[], false]);
    },
  );

  it('does the line under the finger, or nothing when it is gone', () => {
    pause();
    lines.shift();
    game.finger('item:1');
    expect([done, hud.paused]).toEqual([[], true]);
    game.finger('item:2');
    expect([done, hud.paused], 'it has moved, and is still the one that was touched').toEqual([
      ['QUIT'],
      false,
    ]);
  });

  it('keeps the light on its line when another one goes', () => {
    pause();
    down();
    down();
    lines.shift();
    game.frame();
    expect(game.words).toContain('Quit, 2 of 2.');
    game.press('pad', 'A');
    game.frame(2);
    expect(done).toEqual(['QUIT']);
  });

  it('knows two lines with the same words apart', () => {
    lines = ['SOUND', 'SOUND', 'QUIT'].map((label, i) => ({
      label,
      run: () => void done.push(`${label} ${i}`),
    }));
    pause();
    down();
    down();
    expect(game.words).toContain('Sound, 3 of 4.');
    game.press('key', 'A');
    game.frame(2);
    expect(done).toEqual(['SOUND 1']);
  });

  it('does not do the opposite when a line has just changed its words', () => {
    lines[0] = { label: 'SOUND OFF', run: () => void done.push('off') };
    pause();
    down();
    game.press('key', 'A');
    lines[0] = { label: 'SOUND ON', run: () => void done.push('on') };
    game.frame(3);
    expect(done).toEqual([]);
  });
});

it('a press waits for a game that hardly ever looks', () => {
  list = NAMES.map((id) => play(id));
  open([ORDERS[0], 30], false);
  game.press('key', 'C');
  game.frame(5);
  expect(done).toEqual([]);
  game.frame(30);
  expect(done).toEqual(['THIRD']);
});

describe('what the player himself has just changed', () => {
  /** The name behind button A in the last picture. */
  const onA = (): string => /J key: ([^,.]+)/.exec(game.words)?.[1]?.toUpperCase() ?? '';

  it.each(LOOPS)('counts from its first picture on: a game that %s, every %i', (...loop: Loop) => {
    for (let wait = 0; wait <= 2 * loop[1] + 1; wait++) {
      done = [];
      list = NAMES.map((id) => play(id));
      open(loop, false);
      game.push('KeyD', true);
      game.frame(wait);
      const shown = onA();
      game.press('key', 'A');
      game.frame(8);
      expect([[], [shown]], `pressed after ${wait}`).toContainEqual(done);
      // at rest nothing gets lost
      if (!wait || wait > 2 * loop[1]) expect(done, `after ${wait}`).toEqual([shown]);
      game.end();
    }
    open(loop, false);
  });

  it.each(LOOPS)('is so in the menus, too: a game that %s, every %i', (...loop: Loop) => {
    for (let wait = 0; wait <= 2 * loop[1] + 1; wait++) {
      game = new Game(art, ...loop);
      const screen = new TeamSelectScreen({ onDone: vi.fn() });
      game.host.show(screen);
      game.frame(4);
      game.push('KeyD', true);
      game.frame(wait);
      const shown = /Pick your team: ([^,]+)/.exec(game.words)![1]!;
      game.press('key', 'START');
      game.frame(8);
      const chosen = /You are ([^.]+)\./.exec(game.words)?.[1];
      expect([undefined, shown], `pressed after ${wait}`).toContain(chosen);
      if (!wait || wait > 2 * loop[1]) expect(chosen, `after ${wait}`).toBe(shown);
      if (wait <= 2 * loop[1]) game.end();
    }
  });
});
