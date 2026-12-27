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
/** Row of the upper edge of card A in every frame; null where nothing of it can be seen. */
const watch = (seconds: number): (number | null)[] =>
  Array.from(
    { length: Math.round(seconds * 60) },
    () => hud.draw(ui, 0, 1 / 60).find((h) => h.id === 'A')?.seen.y ?? null,
  );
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
    expect(frames[0], 'they make room at once').toBeNull();
    rises(frames.slice(frames.findIndex((y) => y !== null) - 1), null);
  });

  it('leave the strip where it is once it has come up, whatever page they show', () => {
    const strip = (seconds: number): number[] =>
      Array.from({ length: seconds * 60 }, () => {
        const hots = hud.draw(ui, 0, 1 / 60);
        return hots.find((h) => h.id === 'down' || h.id === 'up')?.seen.y ?? ui.h;
      });
    hud.callPlay(call);
    const coming = strip(1);
    const rest = coming.at(-1)!;
    expect(coming[0]).toBeGreaterThan(rest);
    step(1, 0);
    step(0, 1);
    expect(new Set(strip(1))).toEqual(new Set([rest]));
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
    let first;
    for (let f = 0; f < 60 && !first; f++)
      first = hud.draw(ui, 0, 1 / 60).find((h) => h.id === 'A');
    expect(first!.seen.y + first!.seen.h).toBe(ui.h);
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
  });

  it('stops the match once and lets it go on once', () => {
    step(0, 1);
    hud.pause(true);
    expect(at(), 'it was open already').toBe('Restart, 2 of 3');
    expect(onPause.mock.calls).toEqual([[true]]);
    hud.input(press('START'));
    hud.pause(false);
    expect(onPause.mock.calls).toEqual([[true], [false]]);
  });

  it.each(['START', 'B'] as const)('closes with %s, nothing chosen, the cards still there', (b) => {
    step(0, 1);
    hud.input(press(b));
    expect(hud.paused).toBe(false);
    expect(restart).not.toHaveBeenCalled();
    expect(watch(0.1).at(-1)).not.toBeNull();
    expect(hud.words(ui)).toMatch(/^Call a play/);
  });

  it('goes up and down and round, and A does what the line says', () => {
    const seen = [at()];
    for (const y of [-1, -1, 1, 1, 1]) {
      step(0, y);
      seen.push(at());
    }
    const lines = ['Resume, 1 of 3', 'Restart, 2 of 3', 'Quit, 3 of 3'] as const;
    expect(seen).toEqual([0, 2, 1, 2, 0, 1].map((i) => lines[i]));
    step(1, 0);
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
