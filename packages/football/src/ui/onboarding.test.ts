import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildControlsCard,
  hasSeenControls,
  mountOnboarding,
  SEEN_CONTROLS_KEY,
  type Onboarding,
} from './onboarding';

const text = (options?: Parameters<typeof buildControlsCard>[1]): string =>
  buildControlsCard(document, options).textContent ?? '';

describe('How to Play card', () => {
  it('teaches the on-screen buttons, not keyboard keys, to touch players', () => {
    const card = text({ touch: true });
    expect(card).toContain('D-pad');
    expect(card).toContain('A / B / C call a play');
    expect(card).toContain('C hikes the ball');
    expect(card).toContain('Tap GOT IT to start');
    expect(card).not.toMatch(/WASD|J \/ K \/ L|\bL hikes|Press any key|reopens/);
  });

  it('keeps the keyboard legend for desktop players', () => {
    const card = text();
    expect(card).toContain('WASD run');
    expect(card).toContain('J / K / L call a play');
    expect(card).toContain('Press any key to start');
  });

  it('explains the kick meter to both', () => {
    expect(text()).toContain('Hold L');
    expect(text({ touch: true })).toContain('Hold C');
  });

  it('names the team you are really playing', () => {
    expect(text()).toContain('score more than the Deadskins');
    expect(text({ opponent: 'reapers' })).toContain('score more than the Reapers');
    expect(text({ opponent: 'ghouls' })).toContain('score more than the Ghouls');
  });
});

describe('mounted onboarding', () => {
  const mounted: Onboarding[] = [];
  const mount = (options?: Parameters<typeof mountOnboarding>[2]): Onboarding => {
    const onboarding = mountOnboarding(document, window, options);
    mounted.push(onboarding);
    return onboarding;
  };
  const press = (key: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    window.dispatchEvent(event);
    return event;
  };
  const cards = (): Element[] => [...document.querySelectorAll('[data-testid="controls-card"]')];

  beforeEach(() => window.localStorage.setItem(SEEN_CONTROLS_KEY, '1'));
  afterEach(() => {
    mounted.splice(0).forEach((onboarding) => onboarding.dispose());
    window.localStorage.clear();
  });

  it('H reopens the card for the current opponent after a second match mounts', () => {
    const semi = mount({ opponent: 'reapers' });
    semi.dispose();
    const final = mount({ opponent: 'ghouls' });

    press('h');
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.textContent).toContain('score more than the Ghouls');
    expect(final.isOpen()).toBe(true);
    expect(semi.isOpen()).toBe(false);
    expect(document.querySelectorAll('[data-testid="onboard-prompt"]')).toHaveLength(1);
  });

  it('shows the touch rows once the player has switched to the touch pad', () => {
    let touch = false;
    mount(() => ({ touch }));
    press('h');
    expect(cards()[0]!.textContent).toContain('WASD run');
    press(' ');
    expect(cards()).toHaveLength(0);

    touch = true;
    press('?');
    expect(cards()[0]!.textContent).toContain('D-pad run');
    expect(cards()[0]!.textContent).not.toContain('WASD');
  });

  it('dispose stops listening and leaves nothing behind', () => {
    const onboarding = mount();
    press('h');
    onboarding.dispose();
    expect(cards()).toHaveLength(0);
    expect(document.querySelector('[data-testid="onboard-prompt"]')).toBeNull();
    press('h');
    expect(cards()).toHaveLength(0);
  });

  it('only the player dismissing the card counts as having seen it', () => {
    window.localStorage.clear();
    mount().dispose();
    expect(hasSeenControls(window.localStorage)).toBe(false);

    const again = mount();
    expect(again.isOpen()).toBe(true);
    press(' ');
    expect(hasSeenControls(window.localStorage)).toBe(true);
  });
});
