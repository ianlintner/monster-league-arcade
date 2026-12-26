import { describe, expect, it } from 'vitest';
import type { SfxId } from '@monster-league/shared-core';
import { EVENT_CUES, HockeyAudio, SKATE_MIN_INTERVAL_MS } from './hockeyAudio';
import type { HockeyAudioSink } from './hockeyAudio';
import type { EventKind, SimEvent } from '../sim/types';

function sink(muted = false): HockeyAudioSink & { played: SfxId[] } {
  const played: SfxId[] = [];
  return { played, playSfx: (id) => played.push(id), getSettings: () => ({ muted }) };
}

describe('hockey audio', () => {
  it('maps every sim event kind to a cue', () => {
    const kinds: EventKind[] = [
      'faceoff',
      'pass',
      'shot',
      'save',
      'post',
      'goal',
      'check',
      'penalty',
      'period_end',
      'match_end',
      'board_rebound',
      'turbo',
    ];
    for (const kind of kinds) expect(EVENT_CUES[kind]?.length).toBeGreaterThan(0);
  });

  it('plays the goal horn and crowd roar', () => {
    const s = sink();
    new HockeyAudio(s).play({ kind: 'goal', at: 0, team: 'home' });
    expect(s.played).toContain('arena-horn');
    expect(s.played).toContain('crowd-roar');
  });

  it('plays distinct cues for skate, pass, shot, post, save and check', () => {
    const s = sink();
    const a = new HockeyAudio(s);
    for (const kind of ['faceoff', 'pass', 'shot', 'post', 'save', 'check'] as const)
      a.play({ kind, at: 0 } satisfies SimEvent);
    expect(new Set(s.played).size).toBe(6);
  });

  it('honours mute for event cues and skates', () => {
    const s = sink(true);
    const a = new HockeyAudio(s, () => 10_000);
    expect(a.play({ kind: 'goal', at: 0 })).toEqual([]);
    expect(a.skate(3)).toBe(false);
    expect(s.played).toEqual([]);
  });

  it('rate-limits skate scrapes', () => {
    const s = sink();
    let t = 1000;
    const a = new HockeyAudio(s, () => t);
    expect(a.skate(2)).toBe(true);
    t += SKATE_MIN_INTERVAL_MS / 2;
    expect(a.skate(2)).toBe(false);
    t += SKATE_MIN_INTERVAL_MS;
    expect(a.skate(2)).toBe(true);
    expect(a.skate(2)).toBe(false);
  });

  it('is safe with no sink', () => {
    const a = new HockeyAudio(null);
    expect(a.play({ kind: 'check', at: 0 })).toEqual([]);
    expect(a.skate(2)).toBe(false);
    expect(() => a.horn()).not.toThrow();
  });
});
