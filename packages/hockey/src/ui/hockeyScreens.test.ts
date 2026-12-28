import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountHockeyOverlay } from './hockeyScreens';
import type { HockeyOverlayHandle } from './hockeyScreens';
import { howToList, resultCard } from './hockeyPanels';

/**
 * The overlay listens for keys on the window in the capture phase, so it can
 * stop gameplay/UI keys before they reach the page. That capture must only
 * apply while one of its own screens is open: a returning player who skips
 * setup never opens it, and its listener must then leave Space on a focused
 * chrome button (and every other page key) alone.
 */
describe('hockey overlay keyboard scoping', () => {
  let host: HTMLElement;
  let mute: HTMLButtonElement;
  let overlay: HockeyOverlayHandle;

  beforeEach(() => {
    document.body.replaceChildren();
    host = document.createElement('div');
    host.hidden = true;
    mute = document.createElement('button');
    mute.dataset.testid = 'mute-toggle';
    let toggles = 0;
    mute.addEventListener('click', () => {
      toggles += 1;
      mute.setAttribute('aria-pressed', String(toggles % 2 === 1));
    });
    document.body.append(mute, host);
  });

  afterEach(() => {
    overlay?.close();
    document.body.replaceChildren();
  });

  function key(code: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  }

  it('leaves page keys alone until a screen is actually open', () => {
    overlay = mountHockeyOverlay({ host, onFaceoff: () => undefined });
    // Mounted, never shown (the skip-setup boot path).
    expect(host.querySelector<HTMLElement>('[data-testid="hockey-overlay"]')!.hidden).toBe(true);
    mute.focus();
    const event = key('Space');
    expect(event.defaultPrevented).toBe(false);
    // J is the overlay's choose key too; it must reach the page as well.
    expect(key('KeyJ').defaultPrevented).toBe(false);
    expect(overlay.kind).toBeNull();
  });

  it('owns the navigation keys once the setup screen is open', () => {
    overlay = mountHockeyOverlay({ host, onFaceoff: () => undefined });
    overlay.showSetup();
    expect(overlay.kind).toBe('setup');
    const down = key('KeyS');
    expect(down.defaultPrevented).toBe(true);
    expect(
      host.querySelector<HTMLElement>('[data-testid="hockey-overlay"]')!.dataset.activeRow,
    ).toBe('away');
    const right = key('KeyD');
    expect(right.defaultPrevented).toBe(true);
    // Back to closed: the page keys belong to the page again.
    overlay.close();
    expect(key('Space').defaultPrevented).toBe(false);
  });
});

/**
 * Pause is only ever shown from live play: a stray gamepad Start (or P key)
 * while a results, setup or How-to screen is visible must never replace it
 * with the pause dialog (and freeze the match behind the results screen).
 */
describe('hockey overlay pause screen does not clobber other screens', () => {
  let host: HTMLElement;
  let overlay: HockeyOverlayHandle;
  const result = {
    home: 2,
    away: 1,
    winner: 'home' as const,
    reason: 'SCORE',
    shootout: null,
    homeName: 'REAPERS',
    awayName: 'GHOULS',
    players: 1 as const,
  };

  beforeEach(() => {
    document.body.replaceChildren();
    host = document.createElement('div');
    host.hidden = true;
    document.body.append(host);
    overlay = mountHockeyOverlay({ host, onFaceoff: () => undefined });
  });

  afterEach(() => {
    overlay.close();
    document.body.replaceChildren();
  });

  const screen = () => host.querySelector<HTMLElement>('[data-testid="hockey-overlay"]')!;

  it('opens pause from live play and keeps it open if asked again', () => {
    overlay.showPause();
    expect(overlay.kind).toBe('pause');
    expect(screen().dataset.screen).toBe('pause');
    overlay.showPause();
    expect(overlay.kind).toBe('pause');
  });

  it('never replaces the results screen with the pause dialog', () => {
    overlay.showResults(result);
    expect(overlay.kind).toBe('results');
    overlay.showPause();
    expect(overlay.kind).toBe('results');
    expect(screen().dataset.screen).toBe('results');
    expect(host.querySelector('[data-testid="hockey-result"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="hockey-resume"]')).toBeNull();
  });

  it('never replaces the setup or How-to screen with the pause dialog', () => {
    overlay.showSetup();
    overlay.showPause();
    expect(overlay.kind).toBe('setup');
    expect(screen().dataset.screen).toBe('setup');
    overlay.showHowTo('setup');
    overlay.showPause();
    expect(overlay.kind).toBe('howto');
    expect(screen().dataset.screen).toBe('howto');
  });

  it('pauses again once the match is back in live play (overlay closed)', () => {
    overlay.showResults(result);
    overlay.showPause();
    expect(overlay.kind).toBe('results');
    overlay.close();
    overlay.showPause();
    expect(overlay.kind).toBe('pause');
  });
});

/** Every screen can be driven without a pointer, and each button does what it says. */
describe('hockey overlay keyboard navigation', () => {
  let host: HTMLElement;
  let page: HTMLElement;
  let overlay: HockeyOverlayHandle;
  let clock = 0;
  const calls: string[] = [];
  const result = {
    home: 3,
    away: 2,
    winner: 'home' as const,
    reason: 'SHOOTOUT',
    shootout: {
      home: 2,
      away: 1,
      rounds: [
        { team: 'home' as const, scored: true },
        { team: 'away' as const, scored: false },
      ],
    },
    homeName: 'Boneyard Reapers',
    awayName: 'Salem Bayou Ghouls',
    players: 1 as const,
  };

  beforeEach(() => {
    document.body.replaceChildren();
    calls.length = 0;
    clock = 0;
    page = document.createElement('nav');
    host = document.createElement('div');
    host.hidden = true;
    const chrome = document.createElement('div');
    chrome.append(page, host);
    document.body.append(chrome);
    overlay = mountHockeyOverlay({
      host,
      now: () => clock,
      onFaceoff: () => calls.push('faceoff'),
      onResume: () => calls.push('resume'),
      onRestart: () => calls.push('restart'),
      onBack: () => calls.push('hub'),
    });
  });

  afterEach(() => {
    overlay.close();
    document.body.replaceChildren();
  });

  const press = (code: string): void => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }),
    );
  };
  const focused = (): string | undefined =>
    (document.activeElement as HTMLElement | null)?.dataset.testid;
  const activeRow = (): string | undefined =>
    host.querySelector<HTMLElement>('[data-testid="hockey-overlay"]')!.dataset.activeRow;

  it('opens setup with the cursor on the selected team', () => {
    overlay.showSetup();
    expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true');
    expect((document.activeElement as HTMLElement).dataset.value).toBe('nightstalkers');
  });

  it('reaches How to Play from its row and comes back to it', () => {
    overlay.showSetup();
    for (let i = 0; i < 10 && activeRow() !== 'howto'; i++) press('ArrowDown');
    expect(activeRow()).toBe('howto');
    press('Space');
    expect(overlay.kind).toBe('howto');
    expect(focused()).toBe('hockey-howto-back');
    press('KeyJ');
    expect(overlay.kind).toBe('setup');
    expect(activeRow()).toBe('howto');
  });

  it('Space, J and the arrows work on the pause menu', () => {
    overlay.showPause();
    expect(focused()).toBe('hockey-resume');
    press('ArrowRight');
    expect(focused()).toBe('hockey-pause-restart');
    press('KeyS');
    expect(focused()).toBe('hockey-pause-hub');
    press('KeyD');
    expect(focused()).toBe('hockey-resume');
    press('KeyW');
    press('KeyJ');
    expect(calls).toEqual(['hub']);
    overlay.showPause();
    press('Space');
    expect(calls).toEqual(['hub', 'resume']);
    overlay.showPause();
    press('Escape');
    expect(calls).toEqual(['hub', 'resume', 'resume']);
  });

  it('Escape leaves setup: to the arcade first time, back to the result after a match', () => {
    overlay.showSetup();
    press('Escape');
    expect(calls).toEqual(['hub']);
    overlay.close();
    overlay.showResults(result);
    host.querySelector<HTMLButtonElement>('[data-testid="hockey-change-setup"]')!.click();
    expect(overlay.kind).toBe('setup');
    press('Escape');
    expect(overlay.kind).toBe('results');
    expect(calls).toEqual(['hub']);
  });

  it('ignores a key mashed at the horn, then accepts a deliberate one', () => {
    clock = 1000;
    overlay.showResults(result);
    press('Space');
    expect(overlay.kind).toBe('results');
    expect(calls).toEqual([]);
    clock = 2000;
    press('Space');
    expect(calls).toEqual(['restart']);
  });

  const heading = (): string => host.querySelector('.gsn-hockey-overlay__title')!.textContent!;
  const row = (id: string, value: string): HTMLButtonElement =>
    host.querySelector(`[data-testid="hockey-row-${id}"] [data-value="${value}"]`)!;

  it('describes the match that was played, whatever the setup form says by then', () => {
    overlay.showResults(result);
    expect(heading()).toBe('YOU WIN!');
    const card = host.querySelector('[data-testid="hockey-result"]')!.textContent;
    host.querySelector<HTMLButtonElement>('[data-testid="hockey-change-setup"]')!.click();
    row('players', '2').click();
    row('home', 'deadskins').click();
    press('Escape');
    expect(overlay.kind).toBe('results');
    expect(heading()).toBe('YOU WIN!');
    expect(host.querySelector('[data-testid="hockey-result"]')!.textContent).toBe(card);
    // And the other way round: a match of two has no "you", even if the form says one.
    overlay.showResults({ ...result, players: 2 });
    host.querySelector<HTMLButtonElement>('[data-testid="hockey-change-setup"]')!.click();
    row('players', '1').click();
    press('Escape');
    expect(heading()).toBe('FINAL HORN');
  });

  it('names the winner and keeps the shootout apart from the score', () => {
    overlay.showResults({ ...result, home: 2, away: 2 });
    const text = host.querySelector('[data-testid="hockey-result"]')!.textContent!;
    expect(text).toContain('BONEYARD REAPERS WIN!');
    expect(host.querySelector('.gsn-hockey-result__score')!.textContent).toBe('2 - 2');
    expect(host.querySelector('.gsn-hockey-result__detail')!.textContent).toBe('SHOOTOUT 2 - 1');
    const marks = [...host.querySelectorAll<HTMLElement>('[data-shot]')];
    expect(marks.map((m) => `${m.dataset.team}:${m.dataset.shot}`)).toEqual([
      'home:goal',
      'away:miss',
    ]);
  });

  it('keeps Tab inside the open menu and gives the page back on close', () => {
    overlay.showPause();
    expect(page.hasAttribute('inert')).toBe(true);
    overlay.close();
    expect(page.hasAttribute('inert')).toBe(false);
  });

  it('talks to the player, not about them', () => {
    overlay.showHowTo(null);
    const text = host.querySelector('[data-testid="hockey-howto"]')!.textContent!;
    expect(text).not.toMatch(/stranger/i);
    expect(text).toMatch(/shootout/i);
  });
});

/**
 * The zombie franchise was renamed; no hockey screen may still show the old
 * name, in any letter case. The football suite owns the shared registry and the
 * football pages; hockey's own screens are checked here, inside the package.
 */
describe('hockey screens show the renamed team', () => {
  const RETIRED = /deadskin/i;
  let host: HTMLElement;
  let overlay: HockeyOverlayHandle;

  /** Every visible string under `root`: text nodes, attributes that name things. */
  function visibleStrings(root: Element): string[] {
    const strings: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) strings.push(walker.currentNode.textContent ?? '');
    for (const node of [root, ...root.querySelectorAll('*')]) {
      for (const attr of ['aria-label', 'title', 'alt']) {
        const value = node.getAttribute(attr);
        if (value) strings.push(value);
      }
    }
    return strings;
  }

  beforeEach(() => {
    document.body.replaceChildren();
    host = document.createElement('div');
    document.body.append(host);
    overlay = mountHockeyOverlay({ host, onFaceoff: () => undefined });
  });

  afterEach(() => {
    overlay.close();
    document.body.replaceChildren();
  });

  it('names the team Fester Valley Stiffs on the setup screen and in results', () => {
    overlay.showSetup();
    const setup = host.querySelector('[data-testid="hockey-row-away"]')!;
    expect(setup.textContent).toContain('Fester Valley Stiffs');
    expect(visibleStrings(host).join(' ')).not.toMatch(RETIRED);

    overlay.showResults({
      home: 2,
      away: 1,
      winner: 'away' as const,
      reason: 'SCORE',
      shootout: null,
      homeName: 'Boneyard Reapers',
      awayName: 'Fester Valley Stiffs',
      players: 1 as const,
    });
    const card = host.querySelector('[data-testid="hockey-result"]')!;
    expect(card.textContent).toContain('FESTER VALLEY STIFFS WIN!');
    expect(card.textContent).toContain('Fester Valley Stiffs');
    expect(visibleStrings(host).join(' ')).not.toMatch(RETIRED);
  });

  it('names the team Fester Valley Stiffs on the results panels', () => {
    const card = resultCard({
      home: 2,
      away: 1,
      winner: 'home' as const,
      reason: 'SCORE',
      shootout: null,
      homeName: 'Boneyard Reapers',
      awayName: 'Fester Valley Stiffs',
      players: 1 as const,
    });
    expect(card.textContent).toContain('Fester Valley Stiffs');
    expect(visibleStrings(card).join(' ')).not.toMatch(RETIRED);
    expect(visibleStrings(howToList()).join(' ')).not.toMatch(RETIRED);
  });
});
