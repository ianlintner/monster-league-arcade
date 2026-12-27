import { beforeEach, describe, expect, it } from 'vitest';
import type { ScoreSnapshot } from '@monster-league/hockey';
import { mountScorebug } from './hockeyScorebug';

const opening: ScoreSnapshot = { home: 0, away: 0, period: 1, clock: '1:00', phase: 'FACEOFF' };

describe('the score bar above the rink', () => {
  let host: HTMLElement;
  beforeEach(() => {
    host = document.createElement('div');
  });

  it('changes with the teams, even when the score and the clock are the same', () => {
    const show = mountScorebug(host);
    show({ home: 'nightstalkers', away: 'ghouls' }, opening);
    const before = host.innerHTML;
    show({ home: 'reapers', away: 'ghouls' }, opening);
    expect(host.innerHTML).not.toBe(before);
    expect(host.textContent).not.toBe('');
    const reapers = host.innerHTML;
    show({ home: 'reapers', away: 'deadskins' }, opening);
    expect(host.innerHTML).not.toBe(reapers);
    expect(host.childElementCount).toBe(1);
  });

  it('redraws for a new score, clock or period, and only then', () => {
    const show = mountScorebug(host);
    const teams = { home: 'reapers', away: 'ghouls' } as const;
    show(teams, opening);
    const row = host.firstElementChild;
    show(teams, { ...opening, phase: 'PLAY' });
    expect(host.firstElementChild).toBe(row);
    for (const change of [{ home: 1 }, { away: 1 }, { period: 2 }, { clock: '0:59' }]) {
      const last = host.firstElementChild;
      show(teams, { ...opening, ...change });
      expect(host.firstElementChild, JSON.stringify(change)).not.toBe(last);
    }
    show(teams, { ...opening, period: 3 });
    expect(host.querySelector('.gsn-scorebug__meta')?.textContent).toBe('P3');
  });
});
