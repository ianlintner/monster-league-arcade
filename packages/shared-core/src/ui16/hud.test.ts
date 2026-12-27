/** The play call over a match: what answers when, with every list a game can hand over. */
import { beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { emptySnapshot, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import type { Choice } from './cards';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import type { BarState } from './scorebar';
import { testArt, uiFor } from './testKit';
import type { Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load(HUD_ART);
});

type Button = keyof InputSnapshot['pressed'];
const press = (...names: Button[]): InputSnapshot => {
  const s = emptySnapshot();
  for (const n of names) s.pressed[n] = true;
  return s;
};
const push = (x: number, y: number): InputSnapshot => ({ ...emptySnapshot(), x, y });
const still = emptySnapshot();

const BAR: BarState = {
  home: { team: 'reapers', score: 14 },
  away: { team: 'deadskins', score: 10 },
  ball: 'home',
  period: '2ND',
  clock: '1:47',
  tab: '3RD & 6',
};
const plays = (n: number): Choice[] =>
  Array.from({ length: n }, (_, i) => ({ id: `play${i}`, card: { title: `PLAY ${i}`, tag: 'RUN' } }));

let hud: MatchHud;
let ui: Ui;
let call: PlayCall & { onPlay: Mock<PlayCall['onPlay']>; onTrick: Mock<PlayCall['onTrick']> };

/** Let the picture run; returns what can be touched at the end. */
function run(seconds: number): string[] {
  let ids: string[] = [];
  for (let f = 0; f < seconds * 60; f++) ids = hud.draw(ui, 0, 1 / 60).map((h) => h.id);
  return ids.sort();
}

beforeEach(() => {
  hud = new MatchHud({ bar: () => BAR });
  ui = uiFor([1366, 768, 1], art);
  call = {
    plays: plays(9),
    tricks: () => [],
    tricksLeft: () => 0,
    onPlay: vi.fn<PlayCall['onPlay']>(),
    onTrick: vi.fn<PlayCall['onTrick']>(() => true),
  };
});

describe('cards and banners', () => {
  it('are never up together: nothing behind a banner can be chosen', () => {
    hud.callPlay(call);
    expect(run(1)).toContain('A');
    hud.announce({ kind: 'penalty', team: 'reapers', line: 'DELAY OF GAME' });
    expect(run(0.1)).toEqual(['START']);
    expect(hud.choosing).toBe(false);
    hud.input(press('A'));
    expect(call.onPlay).not.toHaveBeenCalled();
    expect(hud.words(ui)).toMatch(/^Penalty/);
    expect(run(4), 'the cards come again').toContain('A');
    expect(hud.choosing).toBe(true);
    hud.input(press('A'));
    expect(call.onPlay).toHaveBeenCalledExactlyOnceWith('play0');
  });

  it('waits with the cards until the banners before them have left', () => {
    hud.announce({ kind: 'firstDown', team: 'reapers' });
    hud.callPlay(call);
    expect(run(0.5)).toEqual(['START']);
    expect(run(4)).toContain('A');
  });
});

describe('a stick that is still pushed', () => {
  it('does not turn pages when the cards come up under it', () => {
    for (let f = 0; f < 60; f++) hud.input(push(1, 0));
    hud.callPlay(call);
    for (let f = 0; f < 60; f++) hud.input(push(1, 0));
    hud.input(press('A'));
    expect(call.onPlay).toHaveBeenCalledExactlyOnceWith('play0');
    hud.callPlay(call);
    hud.input(still);
    hud.input(push(1, 0));
    hud.input(press('A'));
    expect(call.onPlay).toHaveBeenLastCalledWith('play3');
  });
});
