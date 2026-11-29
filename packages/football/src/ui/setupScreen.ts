/**
 * DOM setup screen shown before the football match boots (ML-LEAGUE ticket 2).
 *
 * The pure helpers at the top of this module keep the versioned save and the L2
 * bypass seam independent of the DOM, so both can be unit-tested. The interactive
 * screen is mounted only when the URL carries no setup parameter and the e2e
 * skip key is absent.
 */
import type { MatchSetup } from '../scenes/matchSetup';
import { normalizeSetup } from '../scenes/matchSetup';

/** Last confirmed setup: `{ "v": 1, ...MatchSetup }`. */
export const SETUP_STORAGE_KEY = '***';
/** E2E seam: existing gameplay specs boot straight into the match. */
export const SKIP_SETUP_KEY = 'mla.football.skipSetup';

type ReadStorage = Pick<Storage, 'getItem'> | null;
type WriteStorage = Pick<Storage, 'getItem' | 'setItem'> | null;

/** Any setup param (including future Players/Difficulty/Mode rows) bypasses the screen. */
const SETUP_PARAMS = ['home', 'away', 'arena', 'players', 'difficulty', 'mode'];

export function shouldShowSetup(search: string, storage: ReadStorage): boolean {
  const params = new URLSearchParams(search);
  if (SETUP_PARAMS.some((key) => params.has(key))) return false;
  try {
    if (storage?.getItem(SKIP_SETUP_KEY) === '1') return false;
  } catch {
    /* private mode: fall through to the screen */
  }
  return true;
}

/** Read a versioned setup; invalid JSON or an unknown version never throws. */
export function loadSavedSetup(storage: ReadStorage): MatchSetup | null {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(SETUP_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || (parsed as { v?: unknown }).v !== 1) return null;
    return normalizeSetup(parsed as Record<string, unknown>);
  } catch {
    return null;
  }
}

/** Persist the confirmed setup; storage failures (private mode) are non-fatal. */
export function saveSetup(setup: MatchSetup, storage: WriteStorage): void {
  try {
    storage?.setItem(SETUP_STORAGE_KEY, JSON.stringify({ v: 1, ...setup }));
  } catch {
    /* private mode: the match still starts */
  }
}
