/** Internal sim helpers shared between the rules core and the action resolver. */
import { RINK } from './types';
import type { MatchState, SimEvent } from './types';

export const SPEED = 21;
export const TURBO_MULT = 1.55;
export const PUCK_SPEED = 58;
export const PASS_SPEED = 48;
export const FRICTION = 0.985;
/** How fast a skater pulls the puck onto the stick: like a shot, so taking it is never a jump. */
export const HANDLING_SPEED = PUCK_SPEED;
/** A pass backwards leaves through the passer's own reach; this long they let it go. */
export const RELEASE_SECONDS = 0.25;
export const PICKUP_DISTANCE = 3.2;
/** Separation pushes overlapping skaters out to exactly 2 * playerRadius = 4.4 ft, so a
 *  check must reach a full body width beyond contact or rounding decides the hit. */
export const CONTACT_DISTANCE = RINK.playerRadius * 2;
export const CHECK_RADIUS = 5;
export const SAVE_RADIUS = 6.2;
/** Minimum seconds between two dead-play whistles in a row, so the 10 s stall rule
 *  can never itself look like a stall. */
export const WHISTLE_GRACE = 2;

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

export function findSkater(state: MatchState, id: string | null | undefined) {
  if (!id) return undefined;
  return state.players.find((p) => p.id === id);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
