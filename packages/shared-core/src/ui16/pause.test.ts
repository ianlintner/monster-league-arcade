/** What lies over a match comes and goes in its own time: cards that move, and the pause menu. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySnapshot, type ArcadeButton, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import type { Choice } from './cards';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import { testArt, uiFor } from './testKit';
import { BAR } from './testScreens';
import type { Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load(HUD_ART);
});

const press = (name: ArcadeButton): InputSnapshot => {
  const s = emptySnapshot();
  s.pressed[name] = true;
  return s;
};
const plays = (n: number): Choice[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `play${i}`,
    card: { title: `PLAY ${i}`, tag: 'RUN' },
  }));
const trick: Choice = {
  id: 'gas',
  card: { title: 'GHOUL GAS', tag: '', trick: { icon: 3, blurb: 'Pfft.', state: 'free' } },
};

let hud: MatchHud;
let ui: Ui;
let call: PlayCall;
const restart = vi.fn<() => void>();
const quit = vi.fn<() => void>();
const onPause = vi.fn<(on: boolean) => void>();

/** Push once and let go. */
function step(x: number, y: number): void {
  hud.input({ ...emptySnapshot(), x, y });
  hud.input(emptySnapshot());
}
/** Row of the name on card A in every picture; null where the strip or the window's edge hides it. */
const watch = (seconds: number): (number | null)[] =>
  Array.from({ length: Math.round(seconds * 60) }, () => {
    ui.s.notes = [];
    const hots = hud.draw(ui, 0, 1 / 60);
    const edge = hots.find((h) => h.id === 'down' || h.id === 'up')?.seen.y ?? ui.h;
    const name = ui.s.notes.find((n) => /^(PLAY \d|GHOUL)/.test(n.text));
    ui.s.notes = null;
    return name && name.y < edge ? name.y : null;
  });
/** The titles of the cards that are drawn in the next frame. */
function titles(): string[] {
  ui.s.notes = [];
  hud.draw(ui, 0, 1 / 60);
  const texts = ui.s.notes.map((n) => n.text);
  ui.s.notes = null;
  return texts.filter((t) => t.startsWith('PLAY '));
}

beforeEach(() => {
  [restart, quit, onPause].forEach((f) => f.mockClear());
  hud = new MatchHud({
    bar: () => BAR,
    onPause,
    pauseItems: [
      { label: 'RESTART', run: restart },
      { label: 'QUIT', run: quit },
    ],
  });
  ui = uiFor([1366, 768, 1], art);
  call = {
    plays: plays(9),
    tricks: () => [trick],
    tricksLeft: () => 1,
    onPlay: vi.fn(),
    onTrick: () => 'NOT NOW',
  };
});

describe('cards', () => {
  /** Out of sight or low at first, then always higher, at rest in the end. */
  const rises = (frames: (number | null)[], from: number | null): void => {
    const seen = frames.filter((y) => y !== null);
    expect(seen.length).toBeGreaterThan(20);
    const rest = seen[seen.length - 1]!;
    if (from === null) expect(frames[0]).toBeNull();
    else expect(frames[0], 'on the way in the very frame after the push').toBeGreaterThan(rest);
    expect(seen[0]).toBeGreaterThan(rest);
    expect(seen.every((y, n) => n === 0 || y <= seen[n - 1]!)).toBe(true);
    expect(seen[seen.length - 9]).toBe(rest);
  };

  it('come up from below each time: a new call, another page, the tricks, after a banner', () => {
    hud.callPlay(call);
    rises(watch(0.7), null);
    step(1, 0);
    rises(watch(0.7), 0);
    step(0, 1);
    rises(watch(0.7), 0);
    hud.announce({ kind: 'firstDown', team: 'reapers' });
    const frames = watch(3);
    const away = frames.indexOf(null);
    expect(away / 60, 'they make room').toBeLessThan(0.4);
    rises(frames.slice(frames.findIndex((y, n) => n > away && y !== null) - 1), null);
    hud.callPlay(call);
    rises(watch(0.7), null);
  });

  it('leave the strip where it is once it has come up, whatever page they show', () => {
    const strip = (seconds: number): number[] =>
      Array.from({ length: seconds * 60 }, () => {
        const hots = hud.draw(ui, 0, 1 / 60);
        return hots.find((h) => h.id === 'down' || h.id === 'up')?.seen.y ?? ui.h;
      });
    // a second call brings it up again
    for (let n = 0; n < 2; n++) {
      hud.callPlay(call);
      const coming = strip(1);
      const rest = coming.at(-1)!;
      expect(coming[0]).toBeGreaterThan(rest);
      step(1, 0);
      step(0, 1);
      expect(new Set(strip(1))).toEqual(new Set([rest]));
    }
  });

  it('keep their page while the other list is on show', () => {
    const seven = Array.from({ length: 7 }, (_, n) => ({ ...trick, id: `gas${n}` }));
    const onTrick = vi.fn<(id: string) => true>(() => true);
    const settled = (): string[] => {
      watch(0.6);
      return titles();
    };
    hud.callPlay({ ...call, tricks: () => seven, onTrick });
    watch(1);
    step(1, 0);
    expect(settled()).toEqual(['PLAY 3', 'PLAY 4', 'PLAY 5']);
    step(0, 1);
    step(1, 0);
    expect(settled()).toEqual([]);
    step(0, -1);
    expect(settled()).toEqual(['PLAY 3', 'PLAY 4', 'PLAY 5']);
    step(0, 1);
    watch(0.1);
    hud.input(press('B'));
    expect(onTrick).toHaveBeenCalledExactlyOnceWith('gas4');
    // once a trick is set the plays come back by themselves, with the one it was meant for
    expect(settled()).toEqual(['PLAY 3', 'PLAY 4', 'PLAY 5']);
  });

  it('turn on from the page on show when the list has grown shorter', () => {
    let left = Array.from({ length: 9 }, (_, n) => ({ ...trick, id: `gas${n}` }));
    const onTrick = vi.fn<(id: string) => string>(() => 'NOT NOW');
    /** What button A stands for after this push. */
    const first = (x: number, y: number): string | undefined => {
      onTrick.mockClear();
      step(x, y);
      watch(0.5);
      hud.input(press('A'));
      hud.input(emptySnapshot());
      return onTrick.mock.calls[0]?.[0];
    };
    hud.callPlay({ ...call, tricks: () => left, onTrick });
    watch(0.5);
    expect(first(0, 1)).toBe('gas0');
    expect(first(-1, 0)).toBe('gas6');
    left = left.slice(0, 5);
    expect(first(0, 0), 'the last page there is').toBe('gas3');
    expect(first(-1, 0)).toBe('gas0');
    expect(first(-1, 0)).toBe('gas3');
    left = left.slice(0, 2);
    expect(first(1, 0), 'one page is left').toBe('gas0');
  });

  it('forget that a trick was refused when the page is turned', () => {
    const four = [0, 1, 2, 3].map((n) => ({ ...trick, id: `gas${n}` }));
    hud.callPlay({ ...call, tricks: () => four });
    step(0, 1);
    watch(0.5);
    hud.input(press('A'));
    expect(hud.news()).toBe('Ghoul Gas is refused: not now.');
    step(1, 0);
    expect(hud.news()).toBe('');
    step(-1, 0);
    expect(hud.words(ui)).toContain('L key: Ghoul Gas');
    expect(hud.news()).toBe('');
  });

  it('are missed in words where there are none', () => {
    const read = (): string[] => {
      ui.s.notes = [];
      hud.draw(ui, 0, 0);
      return ui.s.notes.map((n) => n.text);
    };
    hud.callPlay({ ...call, plays: [] });
    watch(1);
    expect(read()).toContain('NO PLAY TO CALL');
    let left = [trick];
    hud.callPlay({ ...call, tricks: () => left });
    step(0, 1);
    watch(1);
    left = [];
    expect(read()).toContain('NO DIRTY TRICKS');
  });

  it('come up from the very edge of the window where there is no strip to hide behind', () => {
    hud.callPlay({ ...call, plays: plays(2), tricks: () => [] });
    /** The lowest row with anything in it. */
    const lowest = (): number => {
      ui.s.clear();
      hud.draw(ui, 0, 1 / 60);
      return Math.floor(ui.s.data.reduce((at, c, i) => (c === 0 ? at : i), 0) / ui.w);
    };
    const bar = lowest();
    let first = bar;
    for (let f = 0; f < 60 && first === bar; f++) first = lowest();
    expect(bar).toBeLessThan(40);
    expect(first).toBe(ui.h - 1);
  });

  it('stay where they are when there is no other page', () => {
    hud.callPlay({ ...call, plays: plays(3) });
    const rest = watch(1).at(-1)!;
    step(1, 0);
    step(-1, 0);
    expect(new Set(watch(0.5))).toEqual(new Set([rest]));
  });

  it('leave when one is called, that one last, and all of them before the snap', () => {
    hud.callPlay(call);
    watch(1);
    hud.input(press('B'));
    const frames = Array.from({ length: 40 }, titles);
    const gone = [0, 1, 2].map((i) => frames.findIndex((f) => !f.includes(`PLAY ${i}`)));
    expect(gone[0]).toBeGreaterThan(5);
    expect(gone[1]).toBeGreaterThan(Math.max(gone[0]!, gone[2]!));
    expect(gone[1]).toBeLessThan(0.45 * 60);
    expect(frames.at(-1)).toEqual([]);
  });

  it('are not asked for in words any more once one is called or a banner is due', () => {
    hud.callPlay(call);
    watch(1);
    expect(hud.words(ui)).toMatch(/^Call a play/);
    hud.input(press('B'));
    expect(hud.words(ui), 'the cards still leave').toBe('');
    watch(0.1);
    expect(hud.words(ui)).toBe('');
    hud.callPlay(call);
    hud.announce({ kind: 'firstDown', team: 'reapers' });
    expect(hud.words(ui)).toBe('');
    watch(0.1);
    expect(hud.words(ui)).toMatch(/^First down/);
  });

  it('are there at once and gone at once for players who asked for less motion', () => {
    ui.calm = true;
    /** Every place at which a card's title is drawn while a second goes by. */
    const places = (): string[] => {
      const seen = new Set<string>();
      for (let f = 0; f < 60; f++) {
        ui.s.notes = [];
        hud.draw(ui, 0, 1 / 60);
        for (const { text, x, y } of ui.s.notes)
          if (text.startsWith('PLAY ')) seen.add(`${text} at ${x}, ${y}`);
      }
      ui.s.notes = null;
      return [...seen].sort();
    };
    hud.callPlay(call);
    const rest = places();
    expect(rest).toHaveLength(3);
    hud.input(press('A'));
    const leaving = places();
    expect(leaving.length).toBeGreaterThan(0);
    // the one that was called stands out in gold, the others stay in their places
    for (const place of leaving) if (!place.startsWith('PLAY 0')) expect(rest).toContain(place);
    expect(leaving.filter((p) => p.startsWith('PLAY 0'))).toHaveLength(1);
    expect(titles()).toEqual([]);
  });

  it.each([0, 1, 2, 3, 8])('show and say which one the coach would call: %i', (n) => {
    hud.callPlay({ ...call, coach: `play${n}` });
    watch(1);
    const top = hud.draw(ui, 0, 0).filter((h) => /^[ABC]$/.test(h.id));
    const highest = Math.min(...top.map((h) => h.seen.y));
    const out = top.filter((h) => h.seen.y === highest).map((h) => h.id);
    expect(out, 'the golden card stands out').toEqual([['A', 'B', 'C'][n % 3]]);
    expect(hud.words(ui)).toContain(`Play ${n}, run, the coach's pick.`);
    expect(hud.words(ui).split("coach's pick")).toHaveLength(2);
  });
});

describe('the pause menu', () => {
  const at = (): string | undefined => /\w+, \d of \d/.exec(hud.words(ui))?.[0];
  beforeEach(() => {
    hud.callPlay(call);
    watch(1);
    hud.input(press('START'));
    watch(0.1);
  });
  /** One line on, and the picture of it. */
  const move = (x: number, y: number): void => {
    step(x, y);
    watch(1 / 60);
  };

  it('stops the match once and lets it go on once', () => {
    move(0, 1);
    hud.pause(true);
    expect(at(), 'it was open already').toBe('Restart, 2 of 3');
    expect(onPause.mock.calls).toEqual([[true]]);
    hud.input(press('START'));
    hud.pause(false);
    expect(onPause.mock.calls).toEqual([[true], [false]]);
  });

  it.each(['START', 'B'] as const)('closes with %s, nothing chosen, the cards still there', (b) => {
    move(0, 1);
    hud.input(press(b));
    expect(hud.paused).toBe(false);
    expect(restart).not.toHaveBeenCalled();
    expect(watch(0.1).at(-1)).not.toBeNull();
    expect(hud.words(ui)).toMatch(/^Call a play/);
  });

  it('goes up and down and round, and A does what the line says', () => {
    const seen = [at()];
    for (const y of [-1, -1, 1, 1, 1]) {
      move(0, y);
      seen.push(at());
    }
    const lines = ['Resume, 1 of 3', 'Restart, 2 of 3', 'Quit, 3 of 3'] as const;
    expect(seen).toEqual([0, 2, 1, 2, 0, 1].map((i) => lines[i]));
    move(1, 0);
    expect(at(), 'sideways is nothing').toBe(lines[1]);
    hud.input(press('A'));
    expect([restart.mock.calls.length, quit.mock.calls.length]).toEqual([1, 0]);
    expect(hud.paused).toBe(false);
  });

  it('does what is touched, and nothing for anything else', () => {
    hud.tap('item:3');
    hud.tap('team:ghouls');
    expect(hud.paused).toBe(true);
    hud.tap('item:2');
    expect([restart.mock.calls.length, quit.mock.calls.length]).toEqual([0, 1]);
    expect(hud.paused).toBe(false);
    hud.tap('item:2');
    expect(quit, 'the menu is closed').toHaveBeenCalledTimes(1);
  });

  it('keeps quiet about a trick that was refused just before', () => {
    hud.input(press('START'));
    step(0, 1);
    watch(0.5);
    hud.input(press('A'));
    expect(hud.news()).toBe('Ghoul Gas is refused: not now.');
    hud.input(press('START'));
    expect(hud.news()).toBe('');
  });

  it('moves with the time it is given, not with the clock on the wall', () => {
    const wall = vi.spyOn(performance, 'now').mockReturnValue(0);
    const look = (t: number): string => {
      ui.s.clear();
      hud.draw(ui, t, 0);
      return ui.s.data.join();
    };
    const first = look(0);
    wall.mockReturnValue(400);
    expect(look(0) === first).toBe(true);
    expect(look(0.4) === first, 'the bones beside the line').toBe(false);
    wall.mockRestore();
  });

  it('lies over a dark field, with the score as bright as before', () => {
    const look = (): { bar: Uint32Array; field: number } => {
      ui.s.clear();
      hud.draw(ui, 0, 0);
      return { bar: ui.s.data.slice(0, ui.w * 26), field: ui.s.get(0, ui.h - 1) >>> 24 };
    };
    const dark = look();
    hud.pause(false);
    const usual = look();
    expect(usual.field).toBe(0);
    expect(dark.field).toBeGreaterThan(100);
    const drawn = [...usual.bar.keys()].filter((i) => usual.bar[i]! >>> 24 === 255);
    expect(drawn.length).toBeGreaterThan(1000);
    expect(drawn.every((i) => dark.bar[i] === usual.bar[i])).toBe(true);
  });
});
