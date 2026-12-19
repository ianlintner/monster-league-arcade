import { describe, expect, it } from 'vitest';
import {
  loadSavedSetup,
  mountSetupScreen,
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

describe('setup screen bowl mode', () => {
  function host(): HTMLElement {
    const node = document.createElement('div');
    document.body.append(node);
    return node;
  }

  it('keeps Difficulty pickable in bowl mode even from a saved 2P setup', () => {
    const node = host();
    const handle = mountSetupScreen({
      host: node,
      initial: { ...chosen, players: 2 },
      initialMode: 'bowl',
      onKickoff: () => {},
    });
    const tile = node.querySelector<HTMLButtonElement>('[data-testid="option-difficulty-easy"]');
    expect(tile).not.toBeNull();
    expect(tile?.disabled).toBe(false);
    tile?.click();
    expect(handle.element.dataset.difficulty).toBe('easy');
    handle.close();
    node.remove();
  });

  it('leaves the keyboard cursor on Home after clicking a Mode tile', () => {
    const node = host();
    const handle = mountSetupScreen({ host: node, initial: chosen, onKickoff: () => {} });
    node.querySelector<HTMLButtonElement>('[data-testid="option-mode-bowl"]')?.click();
    expect(handle.element.dataset.activeRow).toBe('home');
    handle.close();
    node.remove();
  });
});

describe('setup screen compact layout hooks', () => {
  it('puts the controls legend in the header and the warning with Kick Off', () => {
    const node = document.createElement('div');
    document.body.append(node);
    const handle = mountSetupScreen({ host: node, initial: chosen, onKickoff: () => {} });
    const legend = handle.element.querySelector('.gsn-setup__head .gsn-setup__legend');
    expect(legend?.textContent).toContain('W/S Row');
    expect(legend?.textContent).toContain('A/D Option');
    expect(legend?.textContent).toContain('J/Space Confirm');
    expect(legend?.textContent).toContain('M Mode');
    const actionRow = handle.element.querySelector('[data-testid="row-kickoff"]');
    expect(actionRow?.querySelector('[data-testid="setup-kickoff"]')).not.toBeNull();
    expect(actionRow?.querySelector('[data-testid="setup-warning"]')).not.toBeNull();
    handle.close();
    node.remove();
  });
});
