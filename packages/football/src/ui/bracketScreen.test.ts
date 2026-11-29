import { describe, expect, it, vi } from 'vitest';
import { recordHumanResult, startBowlRun } from '../modes/bowlRun';
import { mountBracketScreen } from './bracketScreen';

function host(): HTMLElement {
  const node = document.createElement('div');
  document.body.append(node);
  return node;
}

describe('Monster Bowl bracket screen', () => {
  it('shows all three rounds, highlights the human and a played score', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    recordHumanResult(run, 21, 14);
    const node = host();
    const handle = mountBracketScreen({
      host: node,
      run,
      onPrimary: () => {},
      onSecondary: () => {},
    });

    expect(node.querySelector('[data-testid="bracket-screen"]')).not.toBeNull();
    for (const slot of ['semi-1', 'semi-2', 'championship']) {
      expect(node.querySelector(`[data-testid="bracket-${slot}"]`)).not.toBeNull();
    }
    expect(node.querySelectorAll('[data-you="true"]').length).toBeGreaterThan(0);
    expect(node.querySelector('[data-testid="bracket-semi-1"]')?.textContent).toContain('21');
    handle.close();
    node.remove();
  });

  it('makes resume and abandon distinct explicit actions', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    const onPrimary = vi.fn();
    const onSecondary = vi.fn();
    const node = host();
    const handle = mountBracketScreen({
      host: node,
      run,
      resume: true,
      onPrimary,
      onSecondary,
    });

    expect(node.querySelector('[data-testid="bracket-primary"]')?.textContent).toContain(
      'RESUME MONSTER BOWL',
    );
    expect(node.querySelector('[data-testid="bracket-secondary"]')?.textContent).toContain(
      'ABANDON',
    );
    node.querySelector<HTMLButtonElement>('[data-testid="bracket-primary"]')?.click();
    expect(onPrimary).toHaveBeenCalledTimes(1);
    expect(onSecondary).not.toHaveBeenCalled();
    handle.close();
    node.remove();
  });

  it('shows the Hole of Flame champion and MVP after the final', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    recordHumanResult(run, 21, 14);
    recordHumanResult(run, 27, 20);
    const node = host();
    const handle = mountBracketScreen({
      host: node,
      run,
      onPrimary: () => {},
      onSecondary: () => {},
    });

    expect(node.querySelector('[data-testid="bracket-champion"]')?.textContent).toContain(
      'HOLE OF FLAME',
    );
    expect(node.querySelector('[data-testid="bracket-mvp"]')?.textContent).toContain('MVP:');
    expect(node.querySelector('[data-testid="bracket-secondary"]')).toBeNull();
    handle.close();
    node.remove();
  });
});
