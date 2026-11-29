import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETUP,
  DIFFICULTY_TUNING,
  isArenaId,
  isFactionId,
  normalizeSetup,
  setupFromSearch,
  toSimFaction,
} from './matchSetup';

describe('matchSetup normalisation', () => {
  it('defaults every field when given nothing', () => {
    expect(normalizeSetup()).toEqual(DEFAULT_SETUP);
    expect(setupFromSearch('')).toEqual(DEFAULT_SETUP);
  });

  it('maps every shared-core faction id to its sim faction', () => {
    expect(toSimFaction('reapers')).toBe('REAPERS');
    expect(toSimFaction('deadskins')).toBe('DEADSKINS');
    expect(toSimFaction('nightstalkers')).toBe('NIGHTSTALKERS');
    expect(toSimFaction('ghouls')).toBe('GHOULS');
  });

  it('accepts valid ids, players and difficulty', () => {
    expect(
      normalizeSetup({
        home: 'ghouls',
        away: 'nightstalkers',
        arena: 'ectoplasm-swamp',
        players: 2,
        difficulty: 'nasty',
      }),
    ).toEqual({
      home: 'ghouls',
      away: 'nightstalkers',
      arena: 'ectoplasm-swamp',
      players: 2,
      difficulty: 'nasty',
    });
  });

  it('falls back field-by-field on unknown values', () => {
    expect(
      normalizeSetup({
        home: 'klingons',
        away: 'ghouls',
        arena: 'mount-doom',
        players: 7,
        difficulty: 'impossible',
      }),
    ).toEqual({
      home: 'reapers',
      away: 'ghouls',
      arena: 'cursed-graveyard',
      players: 1,
      difficulty: 'normal',
    });
    expect(isFactionId('ghouls')).toBe(true);
    expect(isFactionId('GH OULS')).toBe(false);
    expect(isArenaId('ectoplasm-swamp')).toBe(true);
    expect(isArenaId('swamp')).toBe(false);
  });

  it('refuses a same-faction pairing without disabling either team', () => {
    const a = normalizeSetup({ home: 'ghouls', away: 'ghouls' });
    expect(a.home).toBe('ghouls');
    expect(a.away).not.toBe(a.home);
    expect(isFactionId(a.away)).toBe(true);

    const b = normalizeSetup({ home: 'deadskins', away: 'deadskins' });
    expect(b).toMatchObject({ home: 'deadskins', away: 'reapers' });
  });
});

describe('setupFromSearch', () => {
  it('reads the full setup seam from a query string', () => {
    expect(
      setupFromSearch(
        '?home=ghouls&away=nightstalkers&arena=brimstone-hellfire-pit&players=2&difficulty=easy',
      ),
    ).toEqual({
      home: 'ghouls',
      away: 'nightstalkers',
      arena: 'brimstone-hellfire-pit',
      players: 2,
      difficulty: 'easy',
    });
  });

  it('reads partial seams and ignores unrelated parameters', () => {
    expect(setupFromSearch('?home=ghouls&quarter=10')).toEqual({
      ...DEFAULT_SETUP,
      home: 'ghouls',
    });
    // A same-faction URL is invalid setup, not a crash.
    expect(setupFromSearch('?home=ghouls&away=ghouls').away).not.toBe('ghouls');
  });
});

describe('DIFFICULTY_TUNING', () => {
  it('keeps normal byte-identical and brackets it with easy and nasty', () => {
    expect(DIFFICULTY_TUNING.normal).toEqual({
      aggression: 'normal',
      cpuPursuitMult: 1,
    });
    expect(DIFFICULTY_TUNING.easy.cpuPursuitMult).toBeLessThan(1);
    expect(DIFFICULTY_TUNING.nasty.cpuPursuitMult).toBeGreaterThan(1);
    expect(DIFFICULTY_TUNING.easy.aggression).toBe('easy');
    expect(DIFFICULTY_TUNING.nasty.aggression).toBe('nasty');
  });
});
