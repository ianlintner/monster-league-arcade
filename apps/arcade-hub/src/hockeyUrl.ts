/**
 * Pure URL/runtime helpers for the hockey page, kept out of the page entry so
 * they can be unit-tested without booting Phaser or WebAudio.
 */
import type { CpuLevel } from '@monster-league/hockey/sim';
import type { FactionId } from '@monster-league/shared-core';

export const DEFAULT_SEED = 666;
export const DEFAULT_PERIOD_SECONDS = 60;

/**
 * A seed is any finite number; anything else (empty, NaN, Infinity, overflow,
 * garbage) falls back to the default. A valid `0` is kept, never treated as
 * missing.
 */
export function parseSeed(raw: string | null): number {
  if (raw === null) return DEFAULT_SEED;
  const trimmed = raw.trim();
  if (trimmed === '') return DEFAULT_SEED;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : DEFAULT_SEED;
}

const FACTIONS: readonly FactionId[] = ['reapers', 'deadskins', 'nightstalkers', 'ghouls'];
export function asFaction(v: string | null, fallback: FactionId): FactionId {
  return v && (FACTIONS as readonly string[]).includes(v) ? (v as FactionId) : fallback;
}

export function asCpu(v: string | null, fallback: CpuLevel): CpuLevel {
  return v === 'easy' || v === 'normal' || v === 'nasty' ? v : fallback;
}

/** Seconds from the shared `MM:SS` text so both displays print the same digits. */
export function parseClockText(text: string): number {
  const [m, s] = text.split(':').map(Number);
  return (m ?? 0) * 60 + (s ?? 0);
}
