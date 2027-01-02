/** One table says who plays where. */
import { describe, expect, it } from 'vitest';
import skeletonDefender from '../../../../public/assets/characters/skeleton-defender.json';
import skeletonQb from '../../../../public/assets/characters/skeleton-qb.json';
import skeletonRunner from '../../../../public/assets/characters/skeleton-runner.json';
import zombieDefender from '../../../../public/assets/characters/zombie-defender.json';
import zombieLineman from '../../../../public/assets/characters/zombie-lineman.json';
import zombieRunner from '../../../../public/assets/characters/zombie-runner.json';
import { DEFENSE_SLOTS, OFFENSE_SLOTS } from '../sim/Roster';
import { FINISHED, OFFERED, castOf } from './casting';

const SHIPPED = [
  skeletonQb,
  skeletonRunner,
  skeletonDefender,
  zombieLineman,
  zombieRunner,
  zombieDefender,
];

describe('the cast of a team', () => {
  it('has somebody for every position, today and with partial rosters', () => {
    for (const finished of [FINISHED, ['skeleton-qb', 'zombie-lineman']]) {
      for (const team of OFFERED) {
        const cast = castOf(team, finished)!;
        expect(Object.keys(cast).sort()).toEqual([...OFFENSE_SLOTS, ...DEFENSE_SLOTS].sort());
        for (const name of Object.values(cast)) expect(finished).toContain(name);
      }
    }
  });

  it('gives a part to a new character as soon as he is finished, and only that part', () => {
    const early = ['skeleton-qb', 'zombie-lineman'];
    expect(castOf('reapers', early)).toMatchObject({ QB: 'skeleton-qb', RB1: 'skeleton-qb' });
    const soon = castOf('reapers', [...early, 'skeleton-runner'])!;
    expect(soon).toMatchObject({ QB: 'skeleton-qb', RB1: 'skeleton-runner', OL1: 'skeleton-qb' });
    expect(castOf('reapers')).toMatchObject({
      QB: 'skeleton-qb',
      RB1: 'skeleton-runner',
      OL1: 'skeleton-defender',
    });
    expect(castOf('deadskins')).toMatchObject({
      QB: 'zombie-runner',
      RB1: 'zombie-runner',
      OL1: 'zombie-lineman',
      LB1: 'zombie-defender',
    });
  });

  it('offers a team only when all of it can be shown', () => {
    expect(OFFERED).toEqual(['reapers', 'deadskins']);
    expect(castOf('nightstalkers')).toBeNull();
    expect(castOf('reapers', ['zombie-lineman'])).toBeNull();
  });

  it('names every finished character by the id of its shipped sheet', () => {
    expect(FINISHED).toHaveLength(6);
    expect([...FINISHED].sort()).toEqual(SHIPPED.map(({ id }) => id).sort());
  });
});
