import { describe, expect, it } from 'vitest';
import { isOpen, receiverBadges } from './receivers';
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

describe('isOpen', () => {
  /** Everybody of the other team at one spot, in yards from the line. */
  const guarded = (x: number, y: number) => {
    const match = runningMatch();
    const { actors, carrier } = match.live!;
    Object.assign(carrier, { x: -6, y: 0 });
    for (const actor of actors) {
      if (actor.side === 'DEFENSE') Object.assign(actor, { x, y });
      if (actor.id === 'home-WR/TE') Object.assign(actor, { x: 12, y: 0 });
    }
    return match;
  };

  it('says whether a throw would arrive, as the rules decide it', () => {
    expect(isOpen(guarded(12, 9), 'home-WR/TE')).toBe(true);
    // next to him, or anywhere on the way
    expect(isOpen(guarded(12, 1), 'home-WR/TE')).toBe(false);
    expect(isOpen(guarded(1, 1.5), 'home-WR/TE')).toBe(false);
    expect(isOpen(guarded(1, 2.2), 'home-WR/TE')).toBe(true);
  });

  it('is never true between plays', () => {
    expect(isOpen(quietMatch(), 'home-WR/TE')).toBe(false);
  });
});
