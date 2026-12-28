import { afterEach, describe, expect, it } from 'vitest';
import { mountHockeyOverlay } from './hockeyScreens';

/** A single player may have either team. Whatever a screen says about "you" is about theirs. */
describe('hockey screens of a single player', () => {
  afterEach(() => document.body.replaceChildren());

  it.each([
    ['home', 'away', {}],
    ['away', 'home', { solo: 'away' }],
  ] as const)('speak to the %s side', (mine, other, side) => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const overlay = mountHockeyOverlay({ host, ...side, onFaceoff: () => undefined });
    const text = (selector: string): string => host.querySelector(selector)!.textContent!;
    const label = (team: string): string => text(`[data-testid="hockey-row-${team}"] small`);
    overlay.showSetup();
    expect([label(mine), label(other)]).toEqual(['You', 'Computer']);

    const result = { home: 2, away: 1, reason: 'SCORE', shootout: null, players: 1 as const };
    const names = { homeName: 'Boneyard Reapers', awayName: 'Salem Bayou Ghouls' };
    overlay.showResults({ ...result, ...names, winner: mine });
    expect(text('.gsn-hockey-overlay__title')).toBe('YOU WIN!');
    overlay.showResults({ ...result, ...names, winner: other });
    expect(text('.gsn-hockey-overlay__title')).toBe('YOU LOSE');

    overlay.showSetup();
    host.querySelector<HTMLElement>('[data-row="players"] [data-value="2"]')!.click();
    expect([label('home'), label('away')]).toEqual(['Player 1', 'Player 2']);
    overlay.close();
  });
});
