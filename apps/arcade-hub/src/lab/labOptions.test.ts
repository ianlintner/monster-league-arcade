/** The address of the workshop page: whatever somebody types there, the page opens and never hangs. */
import { describe, expect, it } from 'vitest';
import { LONGEST_STILL, labOptions } from './labOptions';

describe('the options of the workshop', () => {
  it('opens at the title with two teams when nothing is asked for', () => {
    expect(labOptions('')).toEqual({
      screen: 'title',
      home: 'reapers',
      away: 'deadskins',
      arena: 'cursed-graveyard',
      kind: 'touchdown',
      seed: 1993,
      quarter: 90,
      at: null,
      hands: null,
    });
  });

  it('takes what is asked for', () => {
    expect(
      labOptions(
        '?screen=banner&home=ghouls&away=reapers&arena=ectoplasm-swamp&kind=trick&seed=7&quarter=5&at=2.5&hands=pad:xbox',
      ),
    ).toEqual({
      screen: 'banner',
      home: 'ghouls',
      away: 'reapers',
      arena: 'ectoplasm-swamp',
      kind: 'trick',
      seed: 7,
      quarter: 5,
      at: 2.5,
      hands: { device: 'pad', brand: 'xbox' },
    });
  });

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'nowhere', '', 'PLAY'])(
    'knows no screen called "%s"',
    (name) => {
      expect(labOptions(`?screen=${name}`).screen).toBe('title');
      expect(labOptions(`?kind=${name}`).kind).toBe('touchdown');
      expect(labOptions(`?home=${name}`).home).toBe('reapers');
      expect(labOptions(`?arena=${name}`).arena).toBe('cursed-graveyard');
      expect(labOptions(`?hands=${name}`).hands).toBeNull();
    },
  );

  it.each(['', 'abc', 'NaN', 'Infinity', '-1', '7.5', '1e99', '0x10', ' 7', '4294967296'])(
    'plays the usual match for the seed "%s"',
    (seed) => expect(labOptions(`?seed=${encodeURIComponent(seed)}`).seed).toBe(1993),
  );
  it.each(['0', '7', '2147483647', '4294967295'])('takes the seed %s', (seed) =>
    expect(labOptions(`?seed=${seed}`).seed).toBe(Number(seed)),
  );

  it.each(['', 'long', '-5', '2.5', '901', '1e3'])('plays usual quarters for "%s"', (quarter) =>
    expect(labOptions(`?quarter=${quarter}`).quarter).toBe(90),
  );
  it('never plays a quarter without time', () => expect(labOptions('?quarter=0').quarter).toBe(1));

  it.each(['', 'soon', 'NaN', '-3', 'Infinity', '1e9', '0x1F'])(
    'keeps running when the time to stand still is "%s"',
    (at) => expect(labOptions(`?at=${at}`).at).toBeNull(),
  );
  it('stands still within reason: the page draws every frame up to there at once', () => {
    expect(labOptions('?at=0').at).toBe(0);
    expect(labOptions('?at=.5').at).toBe(0.5);
    expect(labOptions(`?at=${LONGEST_STILL}`).at).toBe(LONGEST_STILL);
    expect(labOptions('?at=86400').at).toBe(LONGEST_STILL);
    expect(LONGEST_STILL).toBeLessThanOrEqual(30);
  });

  it('never lets a team play itself', () => {
    const { home, away } = labOptions('?home=deadskins');
    expect(home).toBe('deadskins');
    expect(away).not.toBe('deadskins');
    const same = labOptions('?home=ghouls&away=ghouls');
    expect(same.home).toBe('ghouls');
    expect(same.away).not.toBe('ghouls');
  });
});
