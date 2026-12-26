import { describe, expect, it } from 'vitest';
import { buildControlsCard } from './onboarding';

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
