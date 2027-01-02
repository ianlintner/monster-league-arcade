/** What the hub hands to the new look of football, and what it hears back. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioManager } from '@monster-league/shared-core';
import type { MatchSetup } from '@monster-league/football';
import { startVisit } from './footballVisit';
import { showOnStage, type StageMatch } from './newLook';

vi.mock('./newLook', () => ({ showOnStage: vi.fn() }));
let fail: (error: unknown, match: MatchSetup) => void;
vi.mock('@monster-league/football/stage', () => ({
  loadFootballStage: vi.fn(async (options: { fail: typeof fail }) => {
    fail = options.fail;
    return () => () => {};
  }),
}));

const setup = { home: 'reapers', away: 'ghouls' } as MatchSetup;
const audio = { getSettings: () => ({ muted: false }) } as unknown as AudioManager;

describe('a football visit', () => {
  let shown: StageMatch;
  const instead = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    startVisit({ setup, title: false, bowl: null, audio }, instead);
    shown = vi.mocked(showOnStage).mock.calls[0]![0];
  });

  it('goes on in the ordinary look with the match that could not be shown', async () => {
    const complain = vi.fn();
    await shown.load(complain);
    const chosen = { home: 'deadskins', away: 'reapers' } as MatchSetup;
    fail(new Error('HTTP 503'), chosen);
    expect(complain).toHaveBeenCalledWith(new Error('HTTP 503'));
    shown.instead();
    expect(instead).toHaveBeenCalledWith(chosen);
  });

  it('leaves it to the hub when nothing has been chosen since', () => {
    shown.instead();
    expect(instead).toHaveBeenCalledWith(undefined);
  });
});
