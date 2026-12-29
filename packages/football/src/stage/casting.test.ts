/** One table says who plays where. */
import { describe, expect, it } from 'vitest';
import served from '../../../../public/assets/characters/skeleton-qb.json';
import { DEFENSE_SLOTS, OFFENSE_SLOTS } from '../sim/Roster';
import { FINISHED, OFFERED, castOf } from './casting';

describe('the cast of a team', () => {
  it('has somebody for every position, today and with the characters to come', () => {
    for (const finished of [FINISHED, [...FINISHED, 'skeleton-runner', 'zombie-defender']]) {
      for (const team of OFFERED) {
        const cast = castOf(team, finished)!;
        expect(Object.keys(cast).sort()).toEqual([...OFFENSE_SLOTS, ...DEFENSE_SLOTS].sort());
        for (const name of Object.values(cast)) expect(finished).toContain(name);
      }
    }
  });

  it('gives a part to a new character as soon as he is finished, and only that part', () => {
    expect(castOf('reapers')).toMatchObject({ QB: 'skeleton-qb', RB1: 'skeleton-qb' });
    const soon = castOf('reapers', [...FINISHED, 'skeleton-runner'])!;
    expect(soon).toMatchObject({ QB: 'skeleton-qb', RB1: 'skeleton-runner', OL1: 'skeleton-qb' });
  });

  it('offers a team only when all of it can be shown', () => {
    expect(OFFERED).toEqual(['reapers', 'deadskins']);
    expect(castOf('nightstalkers')).toBeNull();
    expect(castOf('reapers', ['zombie-lineman'])).toBeNull();
  });

  it('names characters by the names of their files', () => {
    expect(FINISHED).toContain(served.id);
  });
});
