import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawKickMeter } from '@monster-league/shared-core/ui16';
import type * as Kit from '@monster-league/shared-core/ui16';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));
// The meter draws as ever; the test only looks at what it is given.
vi.mock('@monster-league/shared-core/ui16', async (original) => {
  const kit = await original<typeof Kit>();
  return { ...kit, drawKickMeter: vi.fn(kit.drawKickMeter) };
});

let match: PlayedMatch;
afterEach(() => match.end());

const meter = () => vi.mocked(drawKickMeter).mock.lastCall![1];

describe('the meter of a kick', () => {
  it('is there before the snap, because the press that snaps the ball swings it', () => {
    match = startMatch();
    match.choose('FIELD_GOAL');
    match.until(() => match.scene.mode === 'PRE_SNAP');
    match.frame();
    expect(meter()).toMatchObject({ at: 0, locked: false });
    match.hold('C');
    match.until(() => match.scene.kickHoldMs > 0);
    for (let i = 0; i < 20; i++) match.frame();
    expect(match.scene.mode).toBe('LIVE');
    expect(meter().at).toBeGreaterThan(0.1);
  });
});
