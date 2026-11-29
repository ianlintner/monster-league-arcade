/**
 * Tiny DOM-side adapter for the versioned Monster Bowl save (L5/L6).
 * `bowlRun.ts` stays pure; this module owns localStorage and silently discards
 * unreadable saves so a corrupt blob can never brick the setup screen.
 */
import {
  BOWL_RUN_STORAGE_KEY,
  loadBowlRun,
  serializeBowlRun,
  type BowlRun,
} from './bowlRun';

type ReadStorage = Pick<Storage, 'getItem'> | null;
type WriteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

/** Returns null for an absent, corrupt or schema-mismatched save. */
export function readBowlRun(storage: ReadStorage): BowlRun | null {
  try {
    return loadBowlRun(storage?.getItem(BOWL_RUN_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeBowlRun(run: BowlRun, storage: WriteStorage): void {
  try {
    storage?.setItem(BOWL_RUN_STORAGE_KEY, serializeBowlRun(run));
  } catch {
    /* private mode: the run still lives in memory for this page load */
  }
}

export function discardBowlRun(storage: WriteStorage): void {
  try {
    storage?.removeItem(BOWL_RUN_STORAGE_KEY);
  } catch {
    /* private mode: nothing to discard */
  }
}
