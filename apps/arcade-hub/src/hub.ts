import { initChrome } from './chrome';
import {
  FACTIONS,
  assetUrl,
  getArena,
  InputManager,
  type Faction,
} from '@monster-league/shared-core';
import { el } from '@monster-league/shared-core/ui';
import { AudioManager } from '@monster-league/shared-core/audio';

// Shared normalized-art registry: all routes point at the same /assets tree.
const ASSET_ROOT = assetUrl('assets');
const ASSET_SLUGS: Record<string, string> = {
  reapers: 'boneyard_reapers',
  deadskins: 'rotting_deadskins',
  nightstalkers: 'transylvania_nightstalkers',
  ghouls: 'salem_bayou_ghouls',
};
const FACTION_ART: Record<string, { coach: string; crest: string; sheet: string; away: string }> =
  Object.fromEntries(
    Object.entries(ASSET_SLUGS).map(([id, slug]) => [
      id,
      {
        coach: `${ASSET_ROOT}/portraits/coach_${slug}.png`,
        crest: `${ASSET_ROOT}/sprites/crest_${slug}.png`,
        sheet: `${ASSET_ROOT}/sprites/${slug}.png`,
        away: `${ASSET_ROOT}/sprites/${slug}-away.png`,
      },
    ]),
  );
const ARENA_ART: Record<string, string> = {
  cursed_graveyard: `${ASSET_ROOT}/arenas/cursed_graveyard_turf.png`,
  brimstone_hellfire_pit: `${ASSET_ROOT}/arenas/brimstone_hellfire_pit_turf.png`,
  ectoplasm_swamp: `${ASSET_ROOT}/arenas/ectoplasm_swamp_turf.png`,
};
const OFFICIAL_ART = {
  necroRef: `${ASSET_ROOT}/portraits/necro_ref.png`,
  announcer: `${ASSET_ROOT}/portraits/crypt_announcer.png`,
};

initChrome();

// Key-art marquees: resolve every asset through the deployment base so the
// same composed art works at `/` and under the hub's sub-path deployment.
document.querySelectorAll<HTMLElement>('.gsn-marquee__turf').forEach((node) => {
  node.style.backgroundImage = `url("${assetUrl('assets/arenas/cursed_graveyard_turf.png')}")`;
});
document.querySelectorAll<HTMLElement>('.gsn-marquee__ice').forEach((node) => {
  node.style.backgroundImage = `url("${assetUrl('assets/arenas/ectoplasm_swamp_turf.png')}")`;
});
document.querySelectorAll<HTMLImageElement>('.gsn-marquee [data-asset]').forEach((img) => {
  img.src = assetUrl(`assets/${img.dataset.asset}`);
});

const roster = document.getElementById('roster');
const detail = document.getElementById('faction-detail');

/**
 * Extract one animation frame onto a standalone image. The source sheets are
 * multi-frame strips (sprites: 48px cells, portraits: 64px cells), so showing
 * them directly produces a thin unreadable strip. The returned <img> is a real
 * loaded element whose naturalWidth/naturalHeight equal the frame size.
 */
function frameImage(src: string, frameW: number, label: string, testid: string): HTMLImageElement {
  const img = el('img', 'gsn-art-card__img');
  img.alt = label;
  img.dataset.testid = testid;
  img.width = frameW;
  img.height = frameW;
  img.src = src; // fallback if canvas cropping is unavailable
  const source = new Image();
  source.crossOrigin = 'anonymous';
  source.onload = () => {
    if (source.naturalWidth < frameW || source.naturalHeight < frameW) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = frameW;
      canvas.height = frameW;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, 0, 0, frameW, frameW, 0, 0, frameW, frameW);
      img.src = canvas.toDataURL('image/png');
    } catch {
      // Tainted canvas or missing 2D context: keep the original sheet as src.
    }
  };
  source.src = src;
  return img;
}

function imgCard(
  src: string,
  label: string,
  testid?: string,
  options?: { frame?: number; variant?: string },
): HTMLElement {
  const card = el('figure', 'gsn-art-card');
  const img = options?.frame
    ? frameImage(src, options.frame, label, testid ?? '')
    : (() => {
        const plain = el('img', 'gsn-art-card__img');
        plain.src = src;
        plain.alt = label;
        if (testid) plain.dataset.testid = testid;
        return plain;
      })();
  if (options?.variant) card.dataset.variant = options.variant;
  card.append(img, el('figcaption', 'gsn-art-card__label', label));
  return card;
}

function statBar(label: string, value: number, max: number): HTMLElement {
  const row = el('div', 'gsn-statline');
  const fill = el('span', 'gsn-statline__fill');
  fill.style.width = `${Math.max(0, Math.min(100, (value / max) * 100))}%`;
  const bar = el('span', 'gsn-statline__bar');
  bar.append(fill);
  row.append(
    el('span', 'gsn-statline__label', label),
    bar,
    el('span', 'gsn-statline__value', String(value)),
  );
  return row;
}

function showFaction(f: Faction): void {
  if (!detail) return;
  detail.replaceChildren();
  const art = FACTION_ART[f.id];
  if (art) {
    const strip = el('div', 'gsn-art-strip gsn-art-strip--faction');
    strip.append(
      imgCard(art.coach, `${f.name} coach`, 'faction-coach-portrait', { frame: 64 }),
      imgCard(art.crest, `${f.name} crest`, 'faction-crest'),
      imgCard(art.sheet, `${f.name} home kit`, 'faction-spritesheet', { frame: 48 }),
      imgCard(art.away, `${f.name} away kit`, 'faction-away-spritesheet', { frame: 48 }),
    );
    detail.append(strip);
  }
  const dl = el('dl', 'gsn-faction-meta');
  const row = (k: string, v: string): void => {
    const r = el('div', 'gsn-kv');
    r.append(el('dt', undefined, k), el('dd', undefined, v));
    dl.append(r);
  };
  row('Species', f.species);
  row('Home Arena', getArena(f.homeArena).name);
  row('Stars', f.stars.map((s) => `${s.name} (${s.position})`).join(', '));
  row('Death VFX', f.deathVfx);
  detail.append(dl);
  const stats = el('div', 'gsn-faction-stats');
  const values = Object.entries(f.stats).map(([k, v]) => [k, Number(v)] as const);
  const max = Math.max(1, ...values.map(([, v]) => v));
  for (const [k, v] of values) stats.append(statBar(k, v, max));
  detail.append(stats);
}

FACTIONS.forEach((f, i) => {
  const btn = el('button', 'gsn-faction');
  btn.type = 'button';
  const swatch = el('span', 'gsn-faction__swatch');
  swatch.style.background = f.colors.primary;
  btn.append(
    swatch,
    el('span', 'gsn-faction__name', f.name),
    el('span', 'gsn-faction__species', f.species),
  );
  btn.addEventListener('click', () => {
    roster
      ?.querySelectorAll('.gsn-faction')
      .forEach((b) => b.setAttribute('aria-pressed', 'false'));
    btn.setAttribute('aria-pressed', 'true');
    showFaction(f);
  });
  roster?.append(btn);
  if (i === 0) {
    btn.setAttribute('aria-pressed', 'true');
    showFaction(f);
  }
});

// Cabinet Check: controls and audio share one compact broadcast strip.
const checkHost = document.getElementById('cabinet-check');
const controls = el('div', 'gsn-check__controls');
const controlsLabel = el(
  'span',
  'gsn-check__label',
  'P1 WASD + J/K/L + P · P2 Arrows + Z/X/C + Enter',
);
const dpad = el('div', 'gsn-dpad');
dpad.id = 'dpad';
const padEl = el('div', 'gsn-pad');
padEl.id = 'pad';
padEl.dataset.testid = 'pad';
controls.append(controlsLabel, dpad, padEl);

const sound = el('div', 'gsn-check__sound');
sound.append(el('span', 'gsn-check__label', 'CRYPT ANNOUNCER · FM SYNTH'));
const audioBtn = el('button', 'gsn-btn', 'Test Announcer');
audioBtn.type = 'button';
audioBtn.dataset.testid = 'audio-test';
const audioStatus = el('span', 'gsn-audio-status', 'Ready');
audioStatus.dataset.testid = 'audio-status';
const audio = new AudioManager();
audioBtn.addEventListener('click', () => {
  audio
    .unlock()
    .then(() => {
      audio.playSfx('bleep-a');
      return audio.playVoice('welcome');
    })
    .then((kind) => {
      audioStatus.textContent = kind === 'clip' ? 'Clip played' : `Fallback: ${kind}`;
    })
    .catch(() => {
      // Autoplay policy denial or a broken audio path must not throw an
      // unhandled rejection on the click handler.
      audioStatus.textContent = 'Audio unavailable';
    });
});
sound.append(audioBtn, audioStatus);
checkHost?.append(controls, sound);

const keys = new Map<string, HTMLElement>();
for (const b of ['A', 'B', 'C', 'START']) {
  const k = el('div', 'gsn-key', b);
  keys.set(b, k);
  padEl.append(k);
}
const cells: HTMLElement[] = [];
for (let i = 0; i < 9; i++) {
  const c = el('div', 'gsn-dpad__cell');
  cells.push(c);
  dpad.append(c);
}
const input = new InputManager();
input.attach(window);
function tick(): void {
  const activeCells = new Set<number>();
  for (const node of keys.values()) node.dataset.active = 'false';
  for (const player of [0, 1] as const) {
    const s = input.poll(player);
    if (s.x !== 0 || s.y !== 0) {
      const col = s.x > 0.3 ? 2 : s.x < -0.3 ? 0 : 1;
      const rowIdx = s.y > 0.3 ? 2 : s.y < -0.3 ? 0 : 1;
      activeCells.add(rowIdx * 3 + col);
    }
    for (const [name, node] of keys) {
      if (s.buttons[name as 'A' | 'B' | 'C' | 'START']) node.dataset.active = 'true';
    }
  }
  cells.forEach((c, i) => (c.dataset.active = String(activeCells.has(i))));
  requestAnimationFrame(tick);
}
tick();

// Broadcast strip: three arenas plus the two league officials, one tight row.
const stage = el('section', 'gsn-panel gsn-asset-stage');
stage.append(el('h2', 'gsn-panel__title', 'Arenas & League Officials'));
const strip = el('div', 'gsn-art-strip gsn-art-strip--broadcast');
for (const [id, src] of Object.entries(ARENA_ART)) {
  strip.append(imgCard(src, id.replaceAll('_', ' '), `arena-${id}`));
}
strip.append(
  imgCard(OFFICIAL_ART.necroRef, 'Necro-Ref', 'official-necro-ref', { frame: 64 }),
  imgCard(OFFICIAL_ART.announcer, 'Crypt Announcer', 'official-announcer', { frame: 64 }),
);
stage.append(strip);
document.querySelector('.gsn-chrome')?.append(stage);
