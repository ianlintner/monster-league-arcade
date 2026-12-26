/** Default rules configuration for a full arcade hockey match. */
import type { MatchConfig } from './types';

export const DEFAULT_CONFIG: MatchConfig = {
  seed: 666,
  periodSeconds: 60,
  periods: 3,
  homeFaction: 'reapers',
  awayFaction: 'deadskins',
  humans: [],
  homeCpu: 'normal',
  awayCpu: 'normal',
};
