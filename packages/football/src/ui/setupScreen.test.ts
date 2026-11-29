import { describe, expect, it } from 'vitest';
import {
  loadSavedSetup,
  saveSetup,
  shouldShowSetup,
  SETUP_STORAGE_KEY,
  SKIP_SETUP_KEY,
} from './setupScreen';
import type { MatchSetup } from '../scenes/matchSetup';

function store(initial: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const chosen: MatchSetup = {
  home: 'ghouls',
  away: 'nightstalkers',
  arena: 'ectoplasm-swamp',
  players: 1,
  difficulty: 'normal',
};

describe('setup screen persistence', () => {
  it('ignores missing, malformed and wrong-version saves', () => {
    expect(loadSavedSetup(null)).toBeNull();
    expect(loadSavedSetup(store())).toBeNull();
    expect(loadSavedSetup(store({ [SETUP_STORAGE_KEY]: 'not json' }))).toBeNull();
    expect(loadSavedSetup(store({ [SETUP_STORAGE_KEY]: '{"v":2,"home":"ghouls"}' }))).toBeNull();
    expect(
      loadSavedSetup(store({ [SETUP_STORAGE_KEY]: '{"v":1,"home":"ghouls","away":"ghouls"}' })),
    ).toEqual({ ...chosen, home: 'ghouls', away: 'deadskins', arena: 'cursed-graveyard' });
  });

  it('round-trips a versioned setup and rejects a throwing storage', () => {
    const memory = store();
    saveSetup(chosen, memory);
    expect(JSON.parse(memory.getItem(SETUP_STORAGE_KEY)!)).toEqual({ v: 1, ...chosen });
    expect(loadSavedSetup(memory)).toEqual(chosen);
    const broken = {
      getItem: () => {
        throw new Error('private mode');
      },
      setItem: () => {
        throw new Error('private mode');
      },
    };
    expect(loadSavedSetup(broken)).toBeNull();
    expect(() => saveSetup(chosen, broken)).not.toThrow();
  });

  it('bypasses the screen for setup params and the e2e skip key', () => {
    expect(shouldShowSetup('', null)).toBe(true);
    expect(shouldShowSetup('?quarter=10', null)).toBe(true);
    for (const param of ['home', 'away', 'arena', 'players', 'difficulty', 'mode']) {
      expect(shouldShowSetup(`?${param}=anything`, null), param).toBe(false);
    }
    expect(shouldShowSetup('', store({ [SKIP_SETUP_KEY]: '1' }))).toBe(false);
    expect(shouldShowSetup('', store({ [SKIP_SETUP_KEY]: '0' }))).toBe(true);
  });

  it('persists chosen difficulty and normalizes invalid difficulty values', () => {
    const memory = store();
    const nastySetup: MatchSetup = { ...chosen, difficulty: 'nasty' };
    saveSetup(nastySetup, memory);
    expect(loadSavedSetup(memory)?.difficulty).toBe('nasty');
    expect(
      loadSavedSetup(store({ [SETUP_STORAGE_KEY]: '{"v":1,"difficulty":"bogus"}' }))?.difficulty,
    ).toBe('normal');
  });

  it('persists 2P hot-seat and normalizes invalid player counts', () => {
    const memory = store();
    const twoPlayers: MatchSetup = { ...chosen, players: 2 };
    saveSetup(twoPlayers, memory);
    expect(loadSavedSetup(memory)).toEqual(twoPlayers);
    expect(loadSavedSetup(store({ [SETUP_STORAGE_KEY]: '{"v":1,"players":3}' }))?.players).toBe(1);
  });
});
