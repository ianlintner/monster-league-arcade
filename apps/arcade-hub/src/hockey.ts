import { initChrome } from './chrome';
import { buildScorebug } from '@monster-league/shared-core/ui';
import { AudioManager } from '@monster-league/shared-core';
import { unlockOnFirstGesture, wireMuteControls } from './audioControls';
import type { FactionId } from '@monster-league/shared-core';
import type { CpuLevel } from '@monster-league/hockey/sim';
import { bootHockey } from '@monster-league/hockey';

initChrome();
document.body.classList.add('gsn-hockey-live');

const params = new URLSearchParams(location.search);
const factions: readonly FactionId[] = ['reapers', 'deadskins', 'nightstalkers', 'ghouls'];
const asFaction = (v: string | null, fallback: FactionId): FactionId =>
  v && (factions as readonly string[]).includes(v) ? (v as FactionId) : fallback;
const asCpu = (v: string | null, fallback: CpuLevel): CpuLevel =>
  v === 'easy' || v === 'normal' || v === 'nasty' ? v : fallback;

const home = asFaction(params.get('home'), 'nightstalkers');
const away = asFaction(params.get('away'), 'ghouls');
const humans = params.get('humans') === 'away' ? (['away'] as const) : (['home'] as const);
const cfg = {
  seed: Number(params.get('seed') ?? 666) || 666,
  homeFaction: home,
  awayFaction: away,
  humans: [...humans],
  homeCpu: asCpu(params.get('cpu'), 'easy'),
  awayCpu: asCpu(params.get('cpu'), 'normal'),
};

const scorebug = document.getElementById('scorebug');
let current = buildScorebug(home, away, {
  homeScore: 0,
  awayScore: 0,
  quarter: 1,
  clockSeconds: 60,
});
scorebug?.append(current);

const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const audio = new AudioManager();
unlockOnFirstGesture(audio);
audio.attachAutoUnlock();
wireMuteControls(audio);
const host = document.getElementById('game');
if (host) {
  bootHockey(host, {
    config: cfg,
    audioSink: audio,
    reducedMotion: reduced,
    onScore: (hs, as, period, clock) => {
      const next = buildScorebug(home, away, {
        homeScore: hs,
        awayScore: as,
        quarter: period,
        clockSeconds: clock,
      });
      current.replaceWith(next);
      current = next;
    },
  });
}
