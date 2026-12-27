import { describe, expect, it } from 'vitest';
import type { MatchRuntime } from '../scenes/matchController';
import { normalizeSetup } from '../scenes/matchSetup';
import { hudLines } from './hudLines';
import { runningMatch } from './testMatch';

describe('prompts while the receivers wait', () => {
  const live = runningMatch();
  const score = { home: 0, away: 0 };
  const session = { ...live.session, score, quarter: 1, clock: 150, down: 1, yardsToGo: 10 };
  const match = { ...live, session, windowsOpen: true } as unknown as MatchRuntime;
  const words = (touch: boolean): string[] =>
    hudLines(match, normalizeSetup(), touch).prompts.map(({ button, text }) =>
      `${button} ${text}`.trim(),
    );

  it('say which key throws to which letter', () => {
    expect(words(false)).toEqual(['THROW', 'J TO A', 'K TO B', 'L TO C']);
  });

  it('are the letters themselves on a touch screen', () => {
    expect(words(true)).toEqual(['A', 'B', 'C THROW']);
  });
});
