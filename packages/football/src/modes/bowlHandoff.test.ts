import { describe, expect, it, vi } from 'vitest';
import { claimBowlCompletion, type BowlHandoff } from './bowlHandoff';

function handoff(slot: BowlHandoff['slot'] = 'semi-1'): BowlHandoff {
  return { slot, tally: {}, onComplete: () => {} };
}

/** Mirrors bowlComplete() in matchOutcome.ts: the card button and the
 *  A/START/C keyboard edge can both call it before the scene is torn down. */
function report(bowl: BowlHandoff): void {
  if (!claimBowlCompletion(bowl)) return;
  bowl.onComplete({
    slot: bowl.slot,
    homeScore: 21,
    awayScore: 14,
    tally: { ...bowl.tally },
  });
}

describe('bowl handoff completion guard', () => {
  it('reports a result once when both the button and the keyboard edge fire', () => {
    const bowl = handoff();
    const onComplete = vi.fn();
    bowl.onComplete = onComplete;

    report(bowl);
    report(bowl);
    report(bowl);

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith({
      slot: 'semi-1',
      homeScore: 21,
      awayScore: 14,
      tally: {},
    });
    expect(bowl.reported).toBe(true);
  });

  it('does not carry the reported flag into the next match', () => {
    const onSemi = vi.fn();
    const onFinal = vi.fn();
    const semi = { ...handoff('semi-1'), onComplete: onSemi };
    const final = { ...handoff('championship'), onComplete: onFinal };

    report(semi);
    report(final);

    expect(onSemi).toHaveBeenCalledTimes(1);
    expect(onFinal).toHaveBeenCalledTimes(1);
    expect(final.reported).toBe(true);
  });
});
