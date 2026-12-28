import { afterEach, describe, expect, it, vi } from 'vitest';
import { LivePlay } from '../field/LivePlay';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

let match: PlayedMatch;
afterEach(() => match.end());

/** Three runs up the field into the tacklers, as the rules and as the player see them. */
function threeRuns(reducedMotion: boolean) {
  match = startMatch({}, { paintEvery: 0, reducedMotion });
  const { scene } = match;
  const ticks: string[] = [];
  const advance = LivePlay.prototype.advance;
  vi.spyOn(LivePlay.prototype, 'advance').mockImplementation(function (this: LivePlay) {
    const outcome = advance.call(this);
    ticks.push(JSON.stringify([this.snapshot(), scene.liveElapsed]));
    return outcome;
  });
  const results: unknown[] = [];
  let tackles = 0;
  /** The most frames in a row that show all players where they were before. */
  let longest = 0;
  for (let down = 0; down < 3; down++) {
    match.choose('INSIDE_GORE_RUN');
    match.until(() => scene.mode === 'PRE_SNAP');
    match.push('up');
    match.snap();
    let [still, before] = [0, ''];
    match.until(
      () => scene.mode === 'BANNER',
      () => {
        const seen = JSON.stringify(match.stage.players.map(({ u, w }) => [u, w]));
        still = seen === before ? still + 1 : 0;
        before = seen;
        longest = Math.max(longest, still);
      },
    );
    const { outcome } = scene.liveResult!;
    if (outcome.kind === 'WHISTLE' && outcome.reason === 'TACKLE') tackles++;
    const { session, liveElapsed } = scene;
    // Between two plays the clock adds up the time of the frames, whose last digits differ.
    results.push([session.lastResult, session.los, session.clock.toFixed(6), liveElapsed]);
    match.push();
    match.until(() => scene.mode === 'PICK');
  }
  match.end();
  return { ticks, results, tackles, longest };
}

describe('a player who asked for less motion', () => {
  it('gets exactly the same match, but never sees it stand still', () => {
    const usual = threeRuns(false);
    const calm = threeRuns(true);
    expect(usual.tackles).toBe(3);
    // A tackle freezes everybody for four ticks before the whistle. One frame without a tick of
    // its own is no freeze: that happens at any time, because frames and ticks are not in step.
    expect(usual.longest).toBeGreaterThanOrEqual(4);
    expect(calm.longest).toBeLessThanOrEqual(1);
    // Every tick of every play is the same, the frozen ones as well: seeds and replays hold.
    expect(calm.ticks.length).toBeGreaterThan(100);
    expect(calm.ticks).toEqual(usual.ticks);
    expect(calm.results).toEqual(usual.results);
  });
});
