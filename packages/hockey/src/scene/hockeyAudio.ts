/**
 * hockeyAudio — pure event → SFX mapping for the rink scene.
 *
 * The scene never reaches into the synth directly: it hands each sim event to
 * `HockeyAudio`, which maps it to one or more existing `SfxId`s. The sink is a
 * narrow structural interface satisfied by `AudioManager`, so tests use a
 * recording fake. Mute is honoured by the manager itself; the extra guard here
 * prevents a burst of queued cues while the page is muted.
 */
import type { SfxId } from '@monster-league/shared-core';
import type { EventKind, SimEvent } from '../sim/types';

export interface HockeyAudioSink {
  playSfx(id: SfxId): void;
  getSettings?(): { muted: boolean };
}

/** Every hockey event kind has a deliberate, testable cue. */
export const EVENT_CUES: Readonly<Record<EventKind, readonly SfxId[]>> = {
  faceoff: ['ice-skate'],
  pass: ['puck-pass'],
  shot: ['puck-shot'],
  save: ['glove-save'],
  post: ['post-clang'],
  goal: ['arena-horn', 'crowd-roar'],
  check: ['tackle-crunch'],
  penalty: ['penalty-buzzer', 'crowd-groan'],
  period_end: ['arena-horn'],
  match_end: ['arena-horn', 'crowd-roar'],
  board_rebound: ['ice-skate'],
  shootout: ['puck-shot', 'crowd-roar'],
  turbo: ['ice-skate'],
};

/** Skate scrape is throttled so a full line of skaters doesn't machine-gun it. */
export const SKATE_MIN_INTERVAL_MS = 220;

export class HockeyAudio {
  private lastSkate = 0;

  constructor(
    private readonly sink: HockeyAudioSink | null,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Fire the exact cue for one sim event. Returns the ids actually played. */
  play(event: SimEvent): SfxId[] {
    if (!this.sink || this.sink.getSettings?.().muted) return [];
    const ids = [...(EVENT_CUES[event.kind] ?? [])];
    for (const id of ids) this.sink.playSfx(id);
    return ids;
  }

  /**
   * Ambient skate scrape from a moving skater, rate-limited and skipped while
   * muted. Called by the scene for the human skater only (CPU scraping would
   * be a constant wash of noise).
   */
  skate(speed: number): boolean {
    if (!this.sink || this.sink.getSettings?.().muted || speed < 0.15) return false;
    const t = this.now();
    if (t - this.lastSkate < SKATE_MIN_INTERVAL_MS) return false;
    this.lastSkate = t;
    this.sink.playSfx('ice-skate');
    return true;
  }

  /** Period horn + crowd, used by the scene's HUD on a goal/period change. */
  horn(): void {
    if (!this.sink || this.sink.getSettings?.().muted) return;
    this.sink.playSfx('arena-horn');
  }
}
