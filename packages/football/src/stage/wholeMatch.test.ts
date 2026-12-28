import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroundView } from '@monster-league/shared-core/stage';
import { FOOTBALL_LENS } from './graveyard';
import { WINDOWS, tagged } from './testMatch';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

// Whole matches: they take a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let match: PlayedMatch;
afterEach(() => match.end());

/** Somebody at the controls: calls every play in turn, runs, and throws to one after the other. */
function player(): () => void {
  let calls = 0;
  let frames = 0;
  let mode = '';
  return () => {
    const { scene } = match;
    if (scene.mode !== mode) [mode, frames] = [scene.mode, 0];
    if (++frames % 20 > 0) return;
    if (scene.mode === 'PICK') match.tap((['C', 'A', 'C', 'B'] as const)[calls++ % 4]!);
    else if (scene.mode === 'PRE_SNAP') match.tap('C');
    else if (scene.mode === 'LIVE' && scene.isPassPlay && frames > 30) {
      match.push();
      match.tap(scene.windowsOpen ? (['A', 'B', 'C'] as const)[calls % 3]! : 'C');
    } else if (scene.mode === 'LIVE') match.push('up', calls % 3 === 0 ? 'left' : 'right');
    else if (scene.patChoice) match.tap('A');
    else match.push();
  };
}

describe('the ball', () => {
  it.each(Object.entries(WINDOWS))('is in view on every frame of a match %s', (_, window) => {
    const shown = tagged('ball');
    match = startMatch({}, { paintEvery: 20, window });
    const { scene, stage } = match;
    const { width, height, cover } = window;
    const shape = height > width ? 'portrait' : 'landscape';
    const lens = new GroundView({
      width,
      height,
      nearScale: FOOTBALL_LENS.nearScale[shape],
      tilt: FOOTBALL_LENS.tilt[shape],
      farRatio: FOOTBALL_LENS.farRatio,
    });
    const seen = new Set<string>();
    let pictures = 0;
    /** Moments in which the ball was not to be seen, or somebody was missing. */
    const lost: string[] = [];
    const look = (): void => {
      const { u, w, lift } = stage.ball;
      const { x, y, scale } = lens.project(u, w, stage.camera);
      const what = scene.gameOver ? 'FINAL' : scene.ballFlight ? 'FLIGHT' : scene.mode;
      seen.add(what);
      const top = y - Math.round(lift * scale) - 14;
      const { left = { width: 0, height: 0 }, right = left } = cover;
      const underThumb =
        (x - 7 < left.width && y >= height - left.height) ||
        (x + 7 >= width - right.width && y >= height - right.height);
      const inView = x >= 7 && x < width - 7 && top >= 13 && y < height - cover.bottom - 16;
      const name = `${what} in quarter ${scene.session.quarter}: ${x}, ${top} to ${y}`;
      if (underThumb || !inView) lost.push(name);
      if (stage.players.length !== 14) lost.push(`${name}, ${stage.players.length} players`);
      // With everything that is drawn over the field, and the words of the moment.
      if (!match.painted()) return;
      pictures++;
      if (shown(stage.picture) !== 1) lost.push(`${name}, covered`);
    };
    Object.assign(scene.session, { clock: 40 });
    const act = player();
    let quarter = 1;
    match.until(
      () => scene.gameOver,
      () => {
        act();
        look();
        // Short quarters: there is as much to see, in less time.
        if (scene.session.quarter !== quarter) {
          quarter = scene.session.quarter;
          scene.session.clock = Math.min(scene.session.clock, 40);
        }
      },
      900,
    );
    for (let i = 0; i < 90; i++) {
      match.frame();
      look();
    }
    // And the next one, which begins somewhere else.
    match.tap('C');
    for (let i = 0; i < 90; i++) {
      look();
      match.frame();
    }
    expect(lost).toEqual([]);
    const moments = ['BANNER', 'FINAL', 'FLIGHT', 'LIVE', 'PICK', 'PRE_SNAP'];
    expect([...seen].sort()).toEqual(moments);
    expect(pictures).toBeGreaterThan(200);
  });
});
