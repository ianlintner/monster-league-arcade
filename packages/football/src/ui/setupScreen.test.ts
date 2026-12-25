import { describe, expect, it, vi } from 'vitest';
import {
  loadSavedSetup,
  mountSetupScreen,
  revealRow,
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

describe('setup screen scroll reveal', () => {
  function scroller(scrollTop: number): HTMLElement {
    const rows = document.createElement('div');
    Object.defineProperty(rows, 'clientHeight', { value: 263, configurable: true });
    Object.defineProperty(rows, 'scrollHeight', { value: 2000, configurable: true });
    rows.scrollTop = scrollTop;
    rows.getBoundingClientRect = () => ({ top: 204, bottom: 467, height: 263 }) as DOMRect;
    return rows;
  }

  function tileAt(top: number, height = 102): HTMLElement {
    const tile = document.createElement('div');
    tile.getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect;
    return tile;
  }

  it('scrolls a tile below the visible option list into view', () => {
    const rows = scroller(0);
    revealRow(rows, tileAt(1575)); // tile bottom 1473px, scroller ends at 467px
    expect(rows.scrollTop).toBe(1473 - 263 + 6);
  });

  it('scrolls back up for a tile above the visible option list', () => {
    const rows = scroller(1000);
    revealRow(rows, tileAt(154)); // 50px above the scroller's top
    expect(rows.scrollTop).toBe(944);
  });

  it('leaves a tile already in view alone', () => {
    const rows = scroller(300);
    revealRow(rows, tileAt(280)); // visible at 76px into the 263px window
    expect(rows.scrollTop).toBe(300);
  });

  it('keeps the top of a tile taller than the short scroller visible', () => {
    const rows = scroller(0);
    Object.defineProperty(rows, 'clientHeight', { configurable: true, value: 60 });
    rows.getBoundingClientRect = () => ({ top: 99, bottom: 159, height: 60 }) as DOMRect;
    revealRow(rows, tileAt(218, 118)); // 118px tile inside a 60px scroller
    expect(rows.scrollTop).toBe(218 - 99 - 6);
  });

  it('drives keyboard row changes through the same reveal path', () => {
    const node = document.createElement('div');
    document.body.append(node);
    const handle = mountSetupScreen({ host: node, initial: chosen, onKickoff: () => {} });
    const rows = handle.element.querySelector<HTMLElement>('.gsn-setup__rows')!;
    rows.getBoundingClientRect = () => ({ top: 204, bottom: 467, height: 263 }) as DOMRect;
    Object.defineProperty(rows, 'clientHeight', { configurable: true, value: 263 });
    Object.defineProperty(rows, 'scrollHeight', { configurable: true, value: 2000 });
    for (const tile of handle.element.querySelectorAll<HTMLElement>('.gsn-setup__tile')) {
      tile.getBoundingClientRect = () => ({ top: 1575, bottom: 1677, height: 102 }) as DOMRect;
    }
    for (let i = 0; i < 4; i += 1) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', bubbles: true }));
    }
    expect(handle.element.dataset.activeRow).toBe('difficulty');
    expect(rows.scrollTop).toBeGreaterThan(0);
    handle.close();
    node.remove();
  });
});

describe('setup screen frame lifecycle', () => {
  it('owns the frame class and CSS height while mounted, then restores both', () => {
    const node = document.createElement('div');
    document.body.append(node);
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const handle = mountSetupScreen({ host: node, initial: chosen, onKickoff: () => {} });
    expect(document.body.classList.contains('gsn-setup-open')).toBe(true);
    expect(node.style.getPropertyValue('--gsn-setup-frame-h')).toMatch(/^\d+px$/);
    const resizeHandler = add.mock.calls.find(([type]) => type === 'resize')?.[1];
    expect(resizeHandler).toBeDefined();
    handle.close();
    expect(document.body.classList.contains('gsn-setup-open')).toBe(false);
    expect(node.style.getPropertyValue('--gsn-setup-frame-h')).toBe('');
    expect(remove.mock.calls.some(([type, fn]) => type === 'resize' && fn === resizeHandler)).toBe(
      true,
    );
    add.mockRestore();
    remove.mockRestore();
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
