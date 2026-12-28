import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_HOCKEY_SETUP,
  HOCKEY_SETUP_STORAGE_KEY,
  SKIP_HOCKEY_SETUP_KEY,
  hockeyConfigFor,
  loadHockeySetup,
  normalizeHockeySetup,
  saveHockeySetup,
  shouldShowHockeySetup,
} from './hockeySetup';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('full match setup', () => {
  afterEach(() => vi.restoreAllMocks());

  it('defaults to a stranger-friendly Easy single-player match', () => {
    const setup = loadHockeySetup(memoryStorage());
    expect(setup).toEqual(DEFAULT_HOCKEY_SETUP);
    const config = hockeyConfigFor(setup, 42);
    expect(config.periodSeconds).toBe(60);
    expect(config.periods).toBe(3);
    expect(config.humans).toEqual(['home']);
    expect(config.homeCpu).toBe('easy');
  });

  it('has a single player play either side, and two play both', () => {
    const config = hockeyConfigFor(DEFAULT_HOCKEY_SETUP, 42, 'away');
    expect(config.humans).toEqual(['away']);
    expect(config).toEqual({ ...hockeyConfigFor(DEFAULT_HOCKEY_SETUP, 42), humans: ['away'] });
    const two = { ...DEFAULT_HOCKEY_SETUP, players: 2 as const };
    expect(hockeyConfigFor(two, 42, 'away').humans).toEqual(['home', 'away']);
  });

  it('never picks the same team twice and rejects junk values', () => {
    expect(normalizeHockeySetup({ home: 'ghouls', away: 'ghouls', cpu: 'nasty' }).away).not.toBe(
      'ghouls',
    );
    expect(normalizeHockeySetup({ cpu: 'god', players: 9 }).cpu).toBe('easy');
    expect(normalizeHockeySetup({ players: 2 }).players).toBe(2);
  });

  it('saves and reloads a choice, and honours the direct-boot seam', () => {
    const storage = memoryStorage();
    const setup = { ...DEFAULT_HOCKEY_SETUP, home: 'reapers' as const, cpu: 'nasty' as const };
    saveHockeySetup(setup, storage);
    expect(storage.getItem(HOCKEY_SETUP_STORAGE_KEY)).toContain('reapers');
    expect(loadHockeySetup(storage)).toEqual(setup);
    expect(shouldShowHockeySetup('', storage)).toBe(true);
    storage.setItem(SKIP_HOCKEY_SETUP_KEY, '1');
    expect(shouldShowHockeySetup('', storage)).toBe(false);
    expect(shouldShowHockeySetup('?seed=1', memoryStorage())).toBe(false);
  });

  it('works the way the page calls it when the browser blocks storage', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(loadHockeySetup()).toEqual(DEFAULT_HOCKEY_SETUP);
    expect(shouldShowHockeySetup('')).toBe(true);
    expect(() => saveHockeySetup(DEFAULT_HOCKEY_SETUP)).not.toThrow();
  });
});
