/** Internal sim helpers shared between the rules core and the action resolver. */
import type { MatchState, SimEvent } from './types';

export const SPEED = 21;
export const TURBO_MULT = 1.55;
export const PUCK_SPEED = 58;
export const PASS_SPEED = 48;
export const FRICTION = 0.985;
export const PICKUP_DISTANCE = 3.2;
export const CHECK_RADIUS = 4.2;
export const SAVE_RADIUS = 6.2;

export function emit(state: MatchState, event: Omit<SimEvent, 'at'>): void {
  state.events.push({ ...event, at: state.time });
}

/** Advance the seeded PRNG (mulberry32), matching shared-core's sequence. */
export function roll(state: MatchState): number {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
