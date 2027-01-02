import { afterEach, describe, expect, it, vi } from 'vitest';
import { WINDOWS, roomIn } from '../../../shared-core/src/stage/testWindows';
import { FOOTBALL_LENS } from './graveyard';
import { tagged } from './testMatch';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

// Whole matches: they take a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let match: PlayedMatch;
afterEach(() => match.end());

/** Somebody at the controls: calls a card in turn, runs, kicks, and throws to one after another. */
function player(): () => void {
  let calls = 0;
  let frames = 0;
  let mode = '';
  return () => {
    const { scene, ui } = match;
    if (scene.mode !== mode) [mode, frames] = [scene.mode, 0];
    if (++frames % 20 > 0) return;
    if (ui.covers) match.tap('A');
    else if (ui.choosing) {
      match.push();
      // now and then he has to think
      if (calls % 3 === 0 && frames < 110) return;
      match.tap((['C', 'A', 'C', 'B'] as const)[calls++ % 4]!);
    } else if (scene.mode === 'PRE_SNAP') match.tap('C');
    // hold to swing the meter, let go to kick
    else if (scene.mode === 'LIVE' && scene.isKickPlay) match.hold('C', frames % 40 === 20);
    else if (scene.mode === 'LIVE' && scene.isPassPlay && frames > 30) {
      match.push();
      match.tap(scene.windowsOpen ? (['A', 'B', 'C'] as const)[calls % 3]! : 'C');
    } else if (scene.mode === 'LIVE') match.push('up', calls % 3 === 0 ? 'left' : 'right');
    else match.push();
  };
}

describe('the ball', () => {
  it.each(Object.entries(WINDOWS))('is in view on every frame of a match %s', (name, window) => {
    const shown = tagged('ball');
    match = startMatch({}, { paintEvery: 15, window });
    const { scene, stage } = match;
    const { ui } = match;
    const { width, height, insets } = roomIn(window);
    const lens = FOOTBALL_LENS.view(width, height);
    const seen = new Set<string>();
    let pictures = 0;
    let running = 0;
    let huddles = 0;
    /** Frames for which the cards have been up. The camera backs away from them in a second. */
    let asking = 0;
    /** Moments in which the ball was not to be seen, or somebody was missing. */
    const lost: string[] = [];
    const look = (): void => {
      const { u, w, lift } = stage.ball;
      const { x, y, scale } = lens.project(u, w, stage.camera);
      const what = scene.gameOver ? 'FINAL' : scene.ballFlight ? 'FLIGHT' : scene.mode;
      seen.add(what);
      const top = y - Math.round(lift * scale) - 14;
      const { lowerLeft: left = { width: 0, height: 0 }, lowerRight: right = left } = insets;
      const underThumb =
        (x - 7 < left.width && y >= height - left.height) ||
        (x + 7 >= width - right.width && y >= height - right.height);
      const cards = ui.hud.top;
      asking = cards === null ? 0 : asking + 1;
      // the huddle is above the cards, unless they need the whole picture of a small phone
      const above = asking > 60 && ui.raised(height) ? cards! : height;
      const low = cards === null ? height - insets.bottom : above;
      const inView = x >= 7 && x < width - 7 && top >= 13 && y < low;
      const moment = `${what} in quarter ${scene.session.quarter}: ${x}, ${top} to ${y}`;
      // with cards up the thumbs are on them, not on the pad
      if ((underThumb && cards === null) || !inView) lost.push(moment);
      if (asking > 60 && ui.raised(height)) huddles++;
      if (stage.players.length !== 14) lost.push(`${moment}, ${stage.players.length} players`);
      // With everything that is drawn over the field, and the words of the moment. Between two
      // plays a banner or the cards may lie over it, and nothing else ever does.
      if (!match.painted() || ui.above) return;
      if (scene.mode === 'LIVE') running++;
      pictures++;
      if (shown(stage.picture) !== 1) lost.push(`${moment}, covered`);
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
    expect(ui.covers).toBe(true);
    match.tap('A');
    for (let i = 0; i < 90; i++) {
      look();
      match.frame();
    }
    expect(lost).toEqual([]);
    const moments = ['BANNER', 'FINAL', 'FLIGHT', 'LIVE', 'PICK', 'PRE_SNAP'];
    expect([...seen].sort()).toEqual(moments);
    expect(pictures).toBeGreaterThan(200);
    expect(running).toBeGreaterThan(100);
    // only a small upright picture belongs to the cards alone
    expect(huddles > 300).toBe(!/small upright|half/.test(name));
  });
});
