/** What a page hands to a match, whichever way the match is drawn. */
import type { InputManager } from '@monster-league/shared-core';
import type { BowlHandoff } from '../modes/bowlHandoff';
import type { AudioSink } from './matchAudio';
import { MatchScene } from './MatchScene';
import { normalizeSetup, type MatchSetup } from './matchSetup';

export interface MatchOptions {
  production?: boolean;
  audio?: AudioSink;
  input?: InputManager;
  setup?: MatchSetup;
  /** L6: page-owned Monster Bowl callbacks; null keeps exhibition behavior. */
  bowl?: BowlHandoff | null;
}

/** Hand the page's objects to the match scene before Phaser constructs it. */
export function prepareMatch(opts: MatchOptions = {}): void {
  MatchScene.isProduction = opts.production ?? false;
  MatchScene.audioSink = opts.audio ?? null;
  MatchScene.bowl = opts.bowl ?? null;
  // Optional page-owned manager: on-screen touch buttons drive the very same
  // instance the scene polls. Null keeps the scene self-contained in tests.
  MatchScene.inputOverride = opts.input ?? null;
  // Normalised at the single boot boundary: a bad setup object can never reach
  // the roster, sprite or hazard layers. No setup = today's defaults.
  MatchScene.setup = normalizeSetup(opts.setup);
}
