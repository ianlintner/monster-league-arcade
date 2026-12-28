import { describe, expect, it } from 'vitest';
import { receiverBadges } from './receivers';
import { quietMatch, runningMatch } from './testMatch';

const letters = (match: Parameters<typeof receiverBadges>[0]) =>
  Object.fromEntries(receiverBadges(match));

describe('receiverBadges', () => {
  it('hangs A, B and C over the three receivers while you may throw', () => {
    const match = { ...runningMatch(), windowsOpen: true };
    expect(letters(match)).toEqual({ 'home-WR/TE': 'A', 'home-RB2/WR': 'B', 'home-RB1': 'C' });
  });

  it('keeps only the letter of the one who waits for the ball', () => {
    const match = runningMatch();
    const { x, y } = match.live!.actors.find(({ id }) => id === 'home-RB2/WR')!;
    const flight = { fromX: -5, fromY: 0, toX: x, toY: y, t: 0.2, dur: 1, style: 'LOB' as const };
    expect(letters({ ...match, ballFlight: flight })).toEqual({ 'home-RB2/WR': 'B' });
  });

  it('shows none before the windows open and between plays', () => {
    expect(letters(runningMatch())).toEqual({});
    expect(letters({ ...quietMatch(), windowsOpen: true })).toEqual({});
  });
});
