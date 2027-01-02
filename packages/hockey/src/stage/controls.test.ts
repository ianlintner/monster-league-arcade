import { afterEach, describe, expect, it, vi } from 'vitest';
import { WINDOWS } from '../../../shared-core/src/stage/testWindows';
import { startGame, type PlayedGame } from './testGame';
import { endOfPeriod, playing, result, skater, start, wait } from './testWays';

let match: PlayedGame;
afterEach(() => match.end());

describe('the pause menu', () => {
  /** Go down to a line and choose it. */
  const choose = (line: string): void => {
    playing({ carrier: 'home-1' })(match);
    start(match);
    const { items } = match.game.ui.hud.menuState!;
    for (let i = 0; i < items.indexOf(line); i++) match.tap('down');
    match.tap('A');
  };

  it('holds the match, and lets it go on', () => {
    match = startGame();
    playing({ carrier: 'home-1' })(match);
    start(match);
    const { ticks } = match.game.match;
    wait(1)(match);
    expect(match.game.match.ticks).toBe(ticks);
    match.tap('START');
    wait(1)(match);
    expect(match.game.match.ticks).toBeGreaterThan(ticks + 50);
  });

  it('starts again, changes the teams and turns the sound off', () => {
    const [onChangeTeams, turn] = [vi.fn(), vi.fn()];
    const sound = { on: () => true, turn };
    match = startGame({}, { onChangeTeams, sound });
    match.game.match.stats.goals.home = 3;
    choose('RESTART');
    expect(match.game.match).toMatchObject({ phase: 'FACEOFF', stats: { goals: { home: 0 } } });
    choose('SOUND: ON');
    expect(turn).toHaveBeenCalledTimes(1);
    expect(onChangeTeams).not.toHaveBeenCalled();
    choose('NEW TEAMS');
    expect(onChangeTeams).toHaveBeenCalledTimes(1);
  });
});

describe('the other controls that How to Play names', () => {
  it('skates to a mouse that is held on the ice, and stays when it lets go', () => {
    match = startGame();
    playing({ carrier: 'home-1' })(match);
    const { show, game } = match.game;
    const at = () => show.cast.find(({ id }) => id === 'home-1')!;
    const point = (kind: string, x: number, y: number): void => {
      const event = new MouseEvent(kind, { clientX: x, clientY: y });
      game.screen.canvas.dispatchEvent(Object.assign(event, { pointerId: 7 }));
    };
    const moved = (frames: number): { u: number; w: number } => {
      const { u, w } = at();
      for (let i = 0; i < frames; i++) match.frame();
      return { u: at().u - u, w: at().w - w };
    };
    moved(90);
    const before = moved(10);
    expect(Math.hypot(before.u, before.w)).toBeLessThan(0.2);

    const foot = show.stage.floor.stand(at().u, at().w, show.stage.camera);
    point('pointerdown', foot.x + 60, foot.y - 60);
    const there = moved(20);
    expect(there.u).toBeGreaterThan(1);
    expect(there.w).toBeGreaterThan(1);
    point('pointerup', foot.x + 60, foot.y - 60);
    moved(30);
    const after = moved(10);
    expect(Math.hypot(after.u, after.w)).toBeLessThan(0.2);
  });

  it('steers with a thumb that comes down on the left, and never with one that misses a button', () => {
    match = startGame({}, { window: WINDOWS['on a sideways phone']! });
    playing({ carrier: 'home-1' })(match);
    const { show, game } = match.game;
    const { plan, pane } = game.pad;
    expect(game.pad.on).toBe(true);
    const { css } = game.host.grid;
    const touch = (kind: string, x: number, y: number): void => {
      const event = new MouseEvent(kind, { clientX: x * css, clientY: y * css, bubbles: true });
      pane.dispatchEvent(Object.assign(event, { pointerId: 7, pointerType: 'touch' }));
    };
    const moved = (frames: number): { u: number; w: number } => {
      const at = () => show.cast.find(({ id }) => id === 'home-1')!;
      const { u, w } = at();
      for (let i = 0; i < frames; i++) match.frame();
      return { u: at().u - u, w: at().w - w };
    };
    moved(90);
    const { stick, buttons } = plan;
    touch('pointerdown', stick.x, stick.y);
    touch('pointermove', stick.x + 30, stick.y - 30);
    const steered = moved(20);
    expect(steered.u).toBeGreaterThan(1);
    expect(steered.w).toBeGreaterThan(1);
    touch('pointerup', stick.x + 30, stick.y - 30);
    moved(60);
    // to the right of the stick's half and far from every button
    touch('pointerdown', plan.middle + 20, buttons.A.y - buttons.A.r * 4);
    const missed = moved(20);
    expect(Math.hypot(missed.u, missed.w)).toBeLessThan(0.2);
  });

  it('switches with its own key too, and holds turbo without a check', () => {
    match = startGame();
    playing({ carrier: 'away-1' })(match);
    const steered = () =>
      (window as unknown as { __stage: { steered: string[] } }).__stage.steered[0]!;
    const before = steered();
    match.tap('SWITCH');
    expect(steered()).not.toBe(before);
    const { turbo } = skater(match, steered());
    match.hold('up');
    match.hold('TURBO');
    expect(skater(match, steered()).turbo).toBeLessThan(turbo);
    expect(match.game.match.stats.checks.home).toBe(0);
  });
});

describe('a window that is folded away for a moment', () => {
  it('shows the match again when it comes back', () => {
    const room = { width: 480, height: 270, dpr: 1, touch: false };
    match = startGame({}, { window: room });
    match.until(() => match.game.match.phase === 'PLAY');
    const { show } = match.game;
    for (const [width, height] of [
      [480, 0],
      [0, 270],
      [0, 0],
    ] as const) {
      for (const size of [
        { width, height },
        { width: 480, height: 270 },
      ]) {
        Object.assign(room, size);
        window.dispatchEvent(new Event('resize'));
        for (let i = 0; i < 30; i++) match.frame();
      }
      const { u, w } = show.puckSpot;
      const { x, y } = show.stage.view.project(u, w, show.stage.camera);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(480);
      expect(y).toBeGreaterThan(13);
      expect(y).toBeLessThan(270);
    }
  });
});

describe('a finger anywhere on the ice', () => {
  const target = (id: string) => match.game.game.host.hots.find((hot) => hot.id === id)?.seen;

  it('ends a break as soon as it may be skipped', () => {
    match = startGame({}, { window: WINDOWS['on an upright phone']! });
    endOfPeriod(1)(match);
    match.frame();
    expect(target('A')).toBeUndefined();
    wait(2.2)(match);
    const { w, h } = match.game.game.host.grid;
    const [ice, score] = [target('A')!, target('START')!];
    expect(ice).toMatchObject({ x: 0, w, y: score.y + score.h, h: h - score.y - score.h });
  });

  it('brings the final numbers, and is no button at all while they play', () => {
    match = startGame({}, { window: WINDOWS['on a sideways phone']! });
    playing({ carrier: 'home-1' })(match);
    match.frame();
    expect(target('A')).toBeUndefined();
    result(match);
    match.frame();
    expect(target('A')!.w).toBe(match.game.game.host.grid.w);
  });
});
