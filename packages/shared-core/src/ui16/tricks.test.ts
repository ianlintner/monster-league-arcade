/** Dirty tricks tell the truth: set for the coming play, used, or refused, and never one for another. */
import { beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { emptySnapshot, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import { trickChoices, trickIcon } from './cards';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import { BAR } from './testScreens';
import { KEYS, testArt, uiFor } from './testKit';
import type { Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load(HUD_ART);
});

const press = (name: 'A' | 'B' | 'C'): InputSnapshot => {
  const s = emptySnapshot();
  s.pressed[name] = true;
  return s;
};
const down: InputSnapshot = { ...emptySnapshot(), y: 1 };
const LIST = [
  { kind: 'PUMPKIN_BOMB_PASS', name: 'Pumpkin Bomb Pass', blurb: 'Boom.' },
  { kind: 'GHOUL_GAS', name: 'Ghoul Gas', blurb: 'Pfft.' },
  { kind: 'BRIBE_REF', name: 'Bribe Ref', blurb: 'Money.' },
];

let hud: MatchHud;
let ui: Ui;
let set: Set<string>;
let used: Set<string>;
let onTrick: Mock<PlayCall['onTrick']>;
const WHY = 'THE DEMON REF CANNOT BE BOUGHT';

function run(seconds: number): void {
  for (let f = 0; f < seconds * 60; f++) hud.draw(ui, 0, 1 / 60);
}
/** What is written on the picture right now. */
function read(): string[] {
  ui.s.notes = [];
  hud.draw(ui, 0, 0);
  const words = ui.s.notes.filter((n) => n.kind === 'text').map((n) => n.text);
  ui.s.notes = null;
  return words;
}
/** From the plays to the tricks. */
function toTricks(): void {
  hud.input(emptySnapshot());
  hud.input(down);
  run(0.8);
}

beforeEach(() => {
  [set, used] = [new Set(), new Set()];
  onTrick = vi.fn<PlayCall['onTrick']>((id) => {
    if (id === 'BRIBE_REF') return WHY;
    if (!set.delete(id)) set.add(id);
    return true;
  });
  hud = new MatchHud({ bar: () => BAR });
  ui = uiFor([1366, 768, 1], art, KEYS);
  hud.callPlay({
    plays: [{ id: 'dive', card: { title: 'DIVE', tag: 'RUN' } }],
    tricks: () => trickChoices(LIST, (k) => (used.has(k) ? 'used' : set.has(k) ? 'set' : 'free')),
    tricksLeft: () => LIST.length - used.size,
    onPlay: vi.fn(),
    onTrick,
  });
  run(1);
});

describe('a trick that waits for the snap', () => {
  it('is shown as set, not as used, and does not count as spent', () => {
    toTricks();
    hud.input(press('A'));
    run(0.1);
    expect(hud.news()).toBe('Pumpkin Bomb Pass is set for this play.');
    run(0.7);
    expect(hud.words(ui)).toMatch(/^Call a play/);
    expect(hud.words(ui)).toContain('dirty tricks, 3 left, 1 set for this play.');
    expect(read()).toContain('1 TRICK SET');
    toTricks();
    expect(read()).toContain('SET');
    expect(read()).not.toContain('USED');
    expect(hud.words(ui)).toContain('Pumpkin Bomb Pass, set for this play. Boom.');
    expect(hud.words(ui)).not.toContain('used');
    expect(hud.words(ui)).toContain('Ghoul Gas. Pfft.');
  });

  it('can be joined by a second one, and be taken back', () => {
    toTricks();
    hud.input(press('A'));
    run(0.7);
    toTricks();
    hud.input(press('B'));
    run(0.7);
    expect([...set]).toEqual(['PUMPKIN_BOMB_PASS', 'GHOUL_GAS']);
    expect(read()).toContain('2 TRICKS SET');
    toTricks();
    hud.input(press('A'));
    run(0.1);
    expect(hud.news()).toBe('Pumpkin Bomb Pass is taken back.');
    run(0.7);
    expect([...set]).toEqual(['GHOUL_GAS']);
    expect(hud.words(ui)).toContain('1 set for this play');
  });

  it('says why when the game refuses it, stays on the page and lets another one be chosen', () => {
    toTricks();
    const page = hud.words(ui);
    hud.input(press('C'));
    run(0.2);
    expect(onTrick).toHaveBeenCalledExactlyOnceWith('BRIBE_REF');
    expect(read()).toContain('NO!');
    expect(read().join(' ')).toContain(WHY);
    expect(read().join(' '), 'in place of what it would do').not.toContain('MONEY');
    expect(hud.news()).toBe('Bribe Ref is refused: the demon ref cannot be bought.');
    expect(hud.words(ui), 'the page itself is not read out again').toBe(page);
    run(2.5);
    expect(hud.news()).toBe('');
    expect(hud.words(ui)).toBe(page);
    expect(read()).not.toContain('NO!');
    expect(read()).toContain('MONEY');
    expect(hud.words(ui)).toMatch(/^Choose a dirty trick/);
    hud.input(press('C'));
    run(0.1);
    hud.input(press('B'));
    expect(onTrick).toHaveBeenLastCalledWith('GHOUL_GAS');
    run(0.1);
    expect(read()).not.toContain('NO!');
  });

  it('leaves a refusal behind when the page is left', () => {
    toTricks();
    hud.input(press('C'));
    hud.input({ ...emptySnapshot(), y: -1 });
    run(0.1);
    expect(hud.words(ui)).toMatch(/^Call a play/);
    toTricks();
    expect(read()).not.toContain('NO!');
    expect(hud.news()).toBe('');
  });

  it('cannot be chosen again once it is used', () => {
    used.add('PUMPKIN_BOMB_PASS');
    toTricks();
    expect(read()).toContain('USED');
    hud.input(press('A'));
    expect(onTrick).not.toHaveBeenCalled();
  });
});

describe('news about a trick', () => {
  it('comes on a banner with its own picture, as said as it is written', () => {
    hud.announce({
      kind: 'trick',
      team: 'reapers',
      words: 'FIZZLED!',
      line: 'GHOUL GAS: NOT ON THIS PLAY',
      trick: trickIcon('GHOUL_GAS'),
    });
    run(0.8);
    expect(read()).toEqual(expect.arrayContaining(['FIZZLED!', 'GHOUL GAS: NOT ON THIS PLAY']));
    expect(hud.words(ui)).toBe('Fizzled! Ghoul Gas: Not On This Play.');
    // the green cloud of the gas is on the plate
    const sheet = art.get('tricks')!;
    const green = new Set<number>();
    for (let y = 8; y < 32; y++)
      for (let x = 8; x < 32; x++) {
        const c = sheet.data[y * sheet.w + trickIcon('GHOUL_GAS') * 40 + x]!;
        if (((c >> 8) & 255) > (c & 255) + 60) green.add(c);
      }
    expect(green.size).toBeGreaterThan(0);
    expect(ui.s.data.filter((c) => green.has(c)).length).toBeGreaterThan(60);
  });
});
