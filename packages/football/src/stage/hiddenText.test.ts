/** What the buttons do on the field is said in the hidden text, written on the picture or not. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

let match: PlayedMatch;
afterEach(() => match.end());

describe('the hidden text of a match', () => {
  it('says what the buttons do before the snap and while the play runs', () => {
    match = startMatch();
    match.choose('INSIDE_GORE_RUN');
    match.frame();
    expect(match.heard()).toContain('L key: hike. J key: change play.');
    match.snap();
    match.frame();
    expect(match.heard()).toContain('J key: dive. L key: turbo.');
    expect(match.heard()).not.toContain('hike');
  });

  it('says it for a throw, where the letters stand over the receivers', () => {
    match = startMatch();
    match.choose('QUICK_SLANTS');
    match.snap();
    match.frame();
    expect(match.heard()).toContain('L key: find receivers.');
    match.tap('C');
    match.frame();
    expect(match.heard()).toContain('J key: throw. K key: throw. L key: throw.');
  });
});
