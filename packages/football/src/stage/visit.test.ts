/** One visit to the game: from the title to the final score and on to the next match. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager, type ArcadeButton } from '@monster-league/shared-core';
import { noArt, openWindow, type TestWindow } from '../../../shared-core/src/stage/testWindows';
import { DEFAULT_SETUP } from '../scenes/matchSetup';
import type { StageScene } from './stageScene';
import { anyProp, blockTeam } from './testMatch';
import { loadTeams, type FootballArt } from './loadArt';
import { Game } from './testPhaser';
import { Visit, firstSetup, type VisitOptions } from './visit';

vi.mock('phaser', () => import('./testPhaser'));
vi.mock('./loadArt', () => ({
  loadFootballArt: () => Promise.resolve(matchArt()),
  loadTeams: vi.fn(() => Promise.resolve(matchArt().teams)),
}));

const matchArt = () => ({
  props: anyProp(),
  teams: { home: blockTeam(), away: blockTeam() },
});
const LAPTOP: TestWindow = { width: 456, height: 256, dpr: 1, touch: false };

let now = 0;
/** What waits for the next picture, by its number. */
let due = new Map<number, FrameRequestCallback>();
let asked = 0;
let host: HTMLElement;
let input: InputManager;
let visit: Visit;
const bgm: string[] = [];
const audio = {
  playBgm: (id: string) => void bgm.push(id),
  playSfx: () => {},
  playVoice: () => {},
};

beforeEach(() => {
  now = 0;
  due = new Map();
  bgm.length = 0;
  localStorage.clear();
  host = openWindow(LAPTOP, () => now);
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    due.set(++asked, run);
    return asked;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => due.delete(id));
  input = new InputManager();
});
afterEach(() => {
  visit.end();
  Game.running = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(options: Partial<VisitOptions> = {}): void {
  visit = new Visit(
    { host },
    { setup: DEFAULT_SETUP, title: true, input, audio, ...options } as VisitOptions,
    { interface: noArt(), match: matchArt() },
  );
}

/** Let the screen show so many pictures, of a menu or of the match. */
async function frames(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    now += 1000 / 60;
    const runs = [...due.values()];
    due.clear();
    for (const run of runs) run(now);
    Game.running?.step(now, 1000 / 60);
    // pictures that were being fetched may arrive
    await Promise.resolve();
  }
}
async function press(button: ArcadeButton | 'up' | 'down' | 'left' | 'right'): Promise<void> {
  input.setTouch(0, button, true);
  await frames(3);
  input.setTouch(0, button, false);
  await frames(3);
}
const heard = (): string =>
  [...host.querySelectorAll('[data-testid="ui16-live"] > *')]
    .map(({ textContent }) => textContent)
    .filter(Boolean)
    .join(' | ');
const scene = (): StageScene => Game.running!.scene as unknown as StageScene;
const canvases = (): number => host.querySelectorAll('canvas').length;

/** From the title to the first cards, with button A alone. */
async function play(): Promise<void> {
  await frames(40);
  await press('A');
  await frames(40);
  await press('A');
  await frames(20);
  if (!Game.running) await press('A');
  await frames(40);
  await press('A');
  await frames(200);
}

describe('a visit', () => {
  it('leads from the title over teams and match-up to the kick-off, on one picture', async () => {
    open();
    await frames(40);
    expect(canvases()).toBe(1);
    const canvas = host.querySelector('canvas');
    expect(Game.running).toBeNull();
    await press('A');
    await frames(40);
    expect(heard()).toMatch(/Reapers/);
    await play();
    expect(Game.running).not.toBeNull();
    expect(host.querySelector('canvas'), 'the very same picture').toBe(canvas);
    expect(canvases()).toBe(1);
    expect(scene().ui.hud.shown).toHaveLength(3);
    expect(bgm).toContain('graveyard-network');
  });

  it('starts the match of a link at once', async () => {
    open({ title: false, setup: { ...DEFAULT_SETUP, home: 'deadskins', away: 'reapers' } });
    await frames(3);
    expect(Game.running).not.toBeNull();
    expect(heard()).toMatch(/Fester Valley Stiffs 0, Boneyard Reapers 0/);
  });

  it('goes back to the teams and to the title from the pause menu, and out of the match', async () => {
    open();
    await play();
    const choose = async (line: string): Promise<void> => {
      await press('START');
      const { items } = scene().ui.hud.menuState!;
      for (let i = 0; i < items.indexOf(line); i++) await press('down');
      await press('A');
      await frames(30);
    };
    await choose('NEW TEAMS');
    expect(Game.running).toBeNull();
    expect(canvases()).toBe(1);
    await play();
    expect(Game.running).not.toBeNull();
    await choose('LEAVE');
    expect(Game.running).toBeNull();
    expect(canvases()).toBe(1);
  });

  it('plays the same match again from the final score, or asks for new teams', async () => {
    open();
    await play();
    const end = async (): Promise<void> => {
      Object.assign(scene().session, { quarter: 4, clock: 0.05, clockRunning: true });
      for (let i = 0; i < 40 && !scene().ui.covers; i++) await frames(10);
      expect(scene().ui.covers).toBe(true);
      await frames(60);
    };
    await end();
    await press('A');
    await frames(10);
    expect(scene().session.quarter).toBe(1);
    await frames(150);
    await end();
    await press('B');
    await frames(20);
    expect(Game.running).toBeNull();
    expect(heard()).toMatch(/Reapers|Stiffs/);
  });

  it('gives up when the teams it shows next cannot be fetched', async () => {
    vi.mocked(loadTeams).mockImplementationOnce(() => Promise.reject(new Error('HTTP 503')));
    const fail = vi.fn();
    open({ fail });
    await play();
    expect(fail).toHaveBeenCalledWith(new Error('HTTP 503'), expect.anything());
    expect(Game.running).toBeNull();
  });

  it('says which match it was, the one of the teams chosen since', async () => {
    const fail = vi.fn();
    open({ title: false, setup: { ...DEFAULT_SETUP, away: 'ghouls' }, fail });
    await frames(100);
    await press('START');
    const { items } = scene().ui.hud.menuState!;
    for (let i = 0; i < items.indexOf('NEW TEAMS'); i++) await press('down');
    await press('A');
    await frames(30);
    vi.mocked(loadTeams).mockImplementationOnce(() => Promise.reject(new Error('HTTP 503')));
    await press('right');
    await press('A');
    await frames(20);
    await press('A');
    await frames(20);
    const chosen = { home: 'deadskins', away: 'reapers', arena: DEFAULT_SETUP.arena };
    expect(fail).toHaveBeenCalledWith(new Error('HTTP 503'), expect.objectContaining(chosen));
  });

  it('starts no match after it has ended, however late the teams arrive', async () => {
    let arrive!: (teams: FootballArt['teams']) => void;
    vi.mocked(loadTeams).mockImplementationOnce(() => new Promise((done) => (arrive = done)));
    open();
    await play();
    expect(Game.running).toBeNull();
    visit.end();
    arrive(matchArt().teams);
    await frames(10);
    expect(Game.running).toBeNull();
  });

  it('takes its picture and its keys away when it ends', async () => {
    const detach = vi.spyOn(InputManager.prototype, 'detach');
    open();
    await play();
    visit.end();
    expect(host.childElementCount).toBe(0);
    expect(detach).toHaveBeenCalled();
  });
});

describe('the teams of a visit', () => {
  const options = { setup: DEFAULT_SETUP, title: true } as VisitOptions;

  it('are those of the last one', async () => {
    expect(firstSetup(options)).toMatchObject({ home: 'reapers', away: 'deadskins' });
    open();
    await frames(40);
    await press('A');
    await frames(40);
    // the other of the two finished teams
    await press('right');
    await frames(20);
    await play();
    const { home, away } = firstSetup(options);
    expect([home, away].sort()).toEqual(['deadskins', 'reapers']);
    expect(localStorage.getItem('mla.football.newLook.teams')).toBe(`${home} ${away}`);
  });

  it('are never one that has no new characters, nor twice the same', () => {
    for (const saved of ['ghouls reapers', 'reapers reapers', 'nobody', 'reapers', '']) {
      localStorage.setItem('mla.football.newLook.teams', saved);
      expect(firstSetup(options), saved).toMatchObject({ home: 'reapers', away: 'deadskins' });
    }
  });

  it('are those of the link when there is one', () => {
    localStorage.setItem('mla.football.newLook.teams', 'deadskins reapers');
    const link = { ...options, title: false };
    expect(firstSetup(link)).toEqual(DEFAULT_SETUP);
  });
});
