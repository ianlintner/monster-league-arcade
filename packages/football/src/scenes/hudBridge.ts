/**
 * hudBridge — DOM↔scene bridge for the broadcast HUD, huddle overlay and the
 * on-canvas prompt line.
 *
 * Everything here is pure DOM manipulation driven by an explicit state snapshot
 * — no Phaser, no back-reference to the scene — so the scorebug/huddle/control
 * bar wiring is unit-testable against a real (or jsdom) `document`. The scene
 * owns the snapshot; these functions only read it and mutate the DOM in place.
 */
import {
  buildHuddleOverlay,
  buildNastyDrawer,
  type NastyDrawerEntry,
  buildCpuHuddleOverlay,
  downDistanceLabel,
  factionName,
  formatClock,
  formatYards,
  losLabel,
} from '../ui/hud';
import type { FactionId } from '@monster-league/shared-core';
import type { GameSession, NastyKind, TeamId } from '../sim/index';
import { CARNAGE_LIMIT } from '../sim/Roster';
import { NASTY_INFO, getOffensePlay, nastyMenu } from '../sim/index';
import { CONTROLLERS_1P, PLAYER_HINTS, playerHint, type ControllerMap } from './playerControl';

/** Play kind, mirroring MatchScene's `PlayKind` (kept local to avoid importing the
 *  scene just for a type). */
type PlayKind = 'RUN' | 'PASS' | 'PUNT' | 'FIELD_GOAL';

/** Everything the bridge needs about the current frame's game/presentation state. */
export interface HudState {
  session: GameSession;
  mode: 'PICK' | 'PRE_SNAP' | 'LIVE' | 'BANNER';
  bannerText: string;
  isKickPlay: boolean;
  kickLocked: number | null;
  /** The CPU's chosen offense play id while the away team has the ball in its
   *  huddle (null on human downs and on defense). Drives the CPU-offense overlay. */
  cpuPlayId: string | null;
  /** The nasty the CPU coach armed with its play (named in the CPU huddle overlay). */
  cpuNasty?: NastyKind | null;
  /** Fingerprint of the last huddle overlay build; mutated in place on rebuild. */
  huddleFingerprint: string;
  /** Live pass play / receiving windows open (optional: absent = false). */
  isPassPlay?: boolean;
  windowsOpen?: boolean;
  /** Nasty callout line (empty = hidden) and its kind. */
  nastyNotice?: string;
  nastyNoticeKind?: 'call' | 'refuse' | null;
  /** Per-match controller map; absent = 1P legacy (P1 home / CPU away). */
  controllers?: ControllerMap;
  /** Team whose player is currently choosing play/nasty; defaults to possession. */
  activeTeam?: TeamId;
  /** False while the last play's result is still showing before the final card.
   *  Absent = the card is up as soon as the session is GAME_OVER. */
  gameOver?: boolean;
  /** L6: Monster Bowl result returns to the bracket instead of rematching. */
  isBowl?: boolean;
}

/** Team whose player is currently making a playcall or combo choice. */
export function choosingTeam(s: HudState): TeamId {
  return s.activeTeam ?? s.session.possession;
}

function twoPlayer(s: HudState): boolean {
  return s.controllers?.away === 'P2';
}

/** Keyboard key bound to a face button for the human owning `team`. */
export function keyFor(s: HudState, team: TeamId, b: 'A' | 'B' | 'C'): string {
  const controller = (s.controllers ?? CONTROLLERS_1P)[team];
  if (controller === 'CPU') return { A: 'J', B: 'K', C: 'L' }[b];
  return PLAYER_HINTS[controller].buttons.split('/')[{ A: 0, B: 1, C: 2 }[b]]!;
}

/**
 * Coarse pointers (and hybrids already marked by mountTouchControls) get clean
 * arcade labels instead of the desktop keyboard bind legend. Detection is done
 * per call so tests can toggle `gsn-touch-ready` without re-importing.
 */
export function isTouchMode(doc: Document = document, win?: Window | null): boolean {
  if (typeof doc.body !== 'undefined' && doc.body?.classList.contains('gsn-touch-ready')) {
    return true;
  }
  const view = win ?? (typeof window !== 'undefined' ? window : undefined);
  return typeof view?.matchMedia === 'function' && view.matchMedia('(pointer: coarse)').matches;
}

/** The `readyText` prompt caption plus the composed control-bar line. */
export interface ReadyLine {
  readyText: string;
  controlLine: string;
  /** Just the instruction, for the in-viewport prompt overlay. */
  promptLine: string;
}

/** Compose the on-canvas/football-promoted status line for the current frame. */
export function composeReadyLine(s: HudState): ReadyLine {
  const clock = `${String(Math.floor(s.session.clock / 60)).padStart(2, '0')}:${String(
    Math.floor(s.session.clock % 60),
  ).padStart(2, '0')}`;
  const down = `DOWN ${s.session.down} · ${formatYards(s.session.yardsToGo)} TO GO`;

  const prompt = composePrompt(s, down);
  // The header line above already carries the down-and-distance, so drop the
  // trailing ` · DOWN …` some prompts append: the line used to read
  // "DOWN 1 · 10 TO GO … Pre-Snap: … · DOWN 1 · 10 TO GO".
  const instruction = prompt.endsWith(` · ${down}`) ? prompt.slice(0, -(down.length + 3)) : prompt;
  const line = `${down}  ${clock}\n${instruction}`;
  return { readyText: line, controlLine: line, promptLine: instruction };
}

/** What A/B/C really call on this down: 4th down swaps in the punt and field goal. */
function touchPlayCall(down: number): string {
  const names = { RUN: 'Run', PASS: 'Pass', PUNT: 'Punt', FIELD_GOAL: 'Field goal' } as const;
  const calls = catalogForDown(down).map((play, i) => {
    const name = down >= 4 && play.kind === 'RUN' ? 'Go for it' : names[play.kind];
    return `[${'ABC'[i]}] ${name}`;
  });
  return `Call the play — ${calls.join(' · ')}`;
}

/** The final-result card owns the screen (not merely: the session has ended). */
function finalCardUp(s: HudState): boolean {
  return s.session.phase === 'GAME_OVER' && s.mode === 'BANNER' && s.gameOver !== false;
}

/** Touch-mode instruction line: arcade button names, never WASD/key binds. */
function composeTouchPrompt(s: HudState, down: string): string {
  if (finalCardUp(s)) return '';
  const hotSeat = twoPlayer(s);
  // In 1P the away side is the CPU; in 2P both sides are human, and the active
  // player defends when it is not the team with the ball (same rule as the
  // keyboard 2P prompts use `choosingTeam` for).
  const onDefense = s.session.possession === 'away';
  const cpuOffense = !hotSeat && onDefense;
  const twoPlayerDefense = hotSeat && choosingTeam(s) !== s.session.possession;
  // 2P shares the same arcade button names; only the (keyboard) player-hint
  // prefix is dropped, so fourth-down calls and kick instructions stay truthful
  // for the hot-seat player too.
  switch (s.mode) {
    case 'PICK':
      if (s.cpuPlayId) return `CPU OFFENSE — ${getOffensePlay(s.cpuPlayId).name}`;
      if (cpuOffense) return 'CPU has the ball — it is calling its play';
      return touchPlayCall(s.session.down);
    case 'PRE_SNAP':
      if (hotSeat) {
        return twoPlayerDefense
          ? `Defense: [A] Audible · [B] Ref · ${down}`
          : 'Pre-Snap: [C] Hike · [A] Audible · [B] Ref';
      }
      return onDefense
        ? `Defense: [A] Audible · [B] Ref · ${down}`
        : `Pre-Snap: [C] Hike · [A] Audible · [B] Ref`;
    case 'LIVE':
      if (s.isKickPlay && cpuOffense) return `CPU is kicking · ${down}`;
      if (s.isKickPlay) {
        return s.kickLocked === null
          ? `Hold [C] to sweep the kick meter, release to lock · ${down}`
          : `Kick locked · ${down}`;
      }
      if (onDefense && !hotSeat) return 'Defense: D-Pad steer · [B] Switch · [A] Dive tackle';
      if (twoPlayerDefense) return 'Defense: D-Pad run · [B] Switch · [A] Dive';
      if (s.isPassPlay) {
        return s.windowsOpen
          ? 'Passing: [A] [B] [C] throw to receiver (hold = bullet)'
          : 'Passing: [C] open receiver windows · D-Pad move';
      }
      return `Live: D-Pad run · [A] Dive · [C] Turbo`;
    case 'BANNER':
      return s.bannerText;
  }
}

/** The per-mode instruction line. Only lists inputs the scene actually handles. */
function composePrompt(s: HudState, down: string): string {
  // The terminal result card owns the restart instructions; the floating prompt
  // and the docked control bar must not repeat them on top of the field.
  if (finalCardUp(s)) return '';
  if (isTouchMode()) return composeTouchPrompt(s, down);
  const onDefense = s.session.possession === 'away';
  if (twoPlayer(s)) return composeTwoPlayerPrompt(s, onDefense, down);
  switch (s.mode) {
    case 'PICK': {
      if (s.cpuPlayId) {
        // CPU offense: no human pick list — name the AI's called play.
        return `CPU OFFENSE — ${getOffensePlay(s.cpuPlayId).name}`;
      }
      if (onDefense) return 'CPU has the ball — it is calling its play';
      const cat = catalogForDown(s.session.down);
      return `Call the play — [A=J] ${cat[0]!.label} · [B=K] ${cat[1]!.label} · [C=L] ${cat[2]!.label}`;
    }
    case 'PRE_SNAP':
      return onDefense
        ? `Defense: CPU snaps shortly — [A=J] Audible · [A→C → A/B/C] Nasty · [B=K → A/B] Ref · ${down}`
        : `Pre-Snap: [C=L] Hike · [A=J] Audible · [A→C → A/B/C] Nasty · [B=K → A/B] Ref · ${down}`;
    case 'LIVE':
      if (s.isKickPlay && onDefense) return `CPU is kicking · ${down}`;
      if (s.isKickPlay) {
        return s.kickLocked === null
          ? `Hold [C=L] to sweep the kick meter, release to lock · ${down}`
          : `Kick locked · ${down}`;
      }
      if (onDefense) return 'Defense: WASD steer defender · [B=K] switch · [A=J] dive tackle';
      if (s.isPassPlay) {
        return s.windowsOpen
          ? 'Passing: [A=J] [B=K] [C=L] throw to receiver (hold = bullet)'
          : 'Passing: [C=L] open receiver windows · WASD move';
      }
      return 'Live: WASD run · [A=J] Dive · [C=L] Turbo';
    case 'BANNER':
      return s.bannerText;
  }
}

/** 2P hot-seat prompts name the player whose keys are live and use their binds. */
function composeTwoPlayerPrompt(s: HudState, _onePlayerDefense: boolean, down: string): string {
  // In 2P both teams are human: the active player is the one with the ball, not
  // the old 1P "away is always CPU" inverse. Defence prompts stay available if
  // the active team ever differs from the possessing team.
  const team: TeamId = choosingTeam(s);
  const onDefense = team !== s.session.possession;
  const owner = s.controllers![team];
  const lead = `${playerHint(s.controllers!, team)} · `;
  const a = keyFor(s, team, 'A');
  const b = keyFor(s, team, 'B');
  const c = keyFor(s, team, 'C');

  switch (s.mode) {
    case 'PICK': {
      const cat = catalogForDown(s.session.down);
      return `${lead}Call the play — [A=${a}] ${cat[0]!.label} · [B=${b}] ${cat[1]!.label} · [C=${c}] ${cat[2]!.label}`;
    }
    case 'PRE_SNAP':
      return onDefense
        ? `${lead}Defense: [A=${a}] Audible · [${a}→${c} → ${a}/${b}/${c}] Nasty · [B=${b} → ${a}/${b}] Ref · ${down}`
        : `${lead}Pre-Snap: [C=${c}] Hike · [A=${a}] Audible · [${a}→${c} → ${a}/${b}/${c}] Nasty · [B=${b} → ${a}/${b}] Ref · ${down}`;
    case 'LIVE':
      if (s.isKickPlay) {
        return s.kickLocked === null
          ? `${lead}Hold [C=${c}] to sweep the kick meter, release to lock · ${down}`
          : `${lead}Kick locked · ${down}`;
      }
      if (onDefense) {
        const move = owner === 'P2' ? 'arrows' : 'WASD';
        return `${lead}Defense: ${move} steer defender · [B=${b}] switch · [A=${a}] dive tackle`;
      }
      if (s.isPassPlay) {
        return s.windowsOpen
          ? `${lead}Passing: [A=${a}] [B=${b}] [C=${c}] throw to receiver (hold = bullet)`
          : `${lead}Passing: [C=${c}] open receiver windows · ${owner === 'P2' ? 'arrows' : 'WASD'} move`;
      }
      return `${lead}Live: ${owner === 'P2' ? 'arrows' : 'WASD'} run · [A=${a}] Dive · [C=${c}] Turbo`;
    case 'BANNER':
      // GAME_OVER is filtered out by composePrompt/composeTouchPrompt before
      // this branch: the result card owns the restart instructions.
      return s.bannerText;
  }
}

/** The play list in play for the current down (4th down → special teams). */
function catalogForDown(
  down: number,
): ReadonlyArray<{ id: string; label: string; kind: PlayKind }> {
  return down >= 4 ? FOURTH_DOWN_CATALOG : PLAY_CATALOG;
}

// These mirrors keep the bridge self-contained; the scene passes only `down`.
const PLAY_CATALOG: ReadonlyArray<{ id: string; label: string; kind: PlayKind }> = [
  { id: 'INSIDE_GORE_RUN', label: 'Inside Gore Run', kind: 'RUN' },
  { id: 'COFFIN_SWEEP', label: 'Coffin Sweep', kind: 'RUN' },
  { id: 'QUICK_SLANTS', label: 'Quick Slants (Pass)', kind: 'PASS' },
];
const FOURTH_DOWN_CATALOG: ReadonlyArray<{ id: string; label: string; kind: PlayKind }> = [
  { id: 'PUNT', label: 'Punt', kind: 'PUNT' },
  { id: 'FIELD_GOAL', label: 'Field Goal', kind: 'FIELD_GOAL' },
  { id: 'INSIDE_GORE_RUN', label: 'Go For It (Run)', kind: 'RUN' },
];

/** Update the scorebug value cells + meta + clock in place (never rebuild the
 *  component, which would destroy its team names/swatches). */
export function updateScorebug(doc: Document, session: GameSession): void {
  const scorebug = doc.querySelector('[data-testid="scorebug"]');
  if (scorebug) {
    const scores = scorebug.querySelectorAll('.gsn-scorebug__score');
    if (scores.length >= 2 && scores[0] && scores[1]) {
      scores[0].textContent = String(session.score.home);
      scores[1].textContent = String(session.score.away);
    }
    const meta = scorebug.querySelector('.gsn-scorebug__meta');
    if (meta) meta.textContent = `Q${session.quarter}`;
    const center = scorebug.querySelector('.gsn-scorebug__center');
    const clock = center?.children[1];
    if (clock) {
      clock.textContent = `${String(Math.floor(session.clock / 60)).padStart(2, '0')}:${String(
        Math.floor(session.clock % 60),
      ).padStart(2, '0')}`;
    }
  }
}

/** Clear the kinematic banner host when outside BANNER mode (kinematic banners own
 *  their children, so only the children are cleared, never the host element). */
export function clearBannerIfNotActive(doc: Document, mode: HudState['mode']): void {
  if (mode === 'BANNER') return;
  const banner = doc.getElementById('banner');
  if (banner && banner.children.length > 0) banner.replaceChildren();
}

/** Sync the broadcast HUD's game-state cells (casualty skulls, down & distance,
 *  play clock, ball position, bribed-ref badge) from `GameSession` in place.
 *  `finalCard` dims the field behind the result card; it stays false while the last
 *  play's result is still being read. */
export function syncHud(
  doc: Document,
  session: GameSession,
  finalCard = session.phase === 'GAME_OVER',
): void {
  const root =
    doc.querySelector('.gsn-scorebug-shell') ?? doc.querySelector('[data-testid="scorebug"]');
  if (!root) return;
  const s = session;

  // One live possession pip in the scorebug; the result card owns the only
  // restart banner, so hide the docked bar + floating prompt via a body class.
  for (const side of ['home', 'away'] as const) {
    const pip = root.querySelector(`[data-testid="possession-${side}"]`);
    if (pip) pip.setAttribute('data-possession', String(s.possession === side));
  }
  doc.body?.classList.toggle('gsn-game-over', finalCard);

  for (const side of ['home', 'away'] as const) {
    const row = root.querySelector(`[data-testid="skulls-${side}"]`);
    if (!row) continue;
    const count = s.roster[side].casualties;
    const warning = count === CARNAGE_LIMIT - 1;
    if (warning) row.setAttribute('data-warning', 'forfeit');
    else row.removeAttribute('data-warning');
    row.setAttribute(
      'aria-label',
      warning ? `${count} casualties — 1 more = forfeit` : `${count} casualties`,
    );
    row.querySelectorAll('.gsn-skull').forEach((skull, i) => {
      skull.setAttribute('data-lit', String(i < count));
    });
    const label = row.querySelector<HTMLElement>('.gsn-skulls__warning');
    if (label) label.hidden = !warning;
  }

  const playclock = root.querySelector('.gsn-scorebug__playclock');
  if (playclock) playclock.textContent = `PLAY ${formatClock(s.playClock)}`;
  const down = root.querySelector('.gsn-scorebug__down');
  if (down) down.textContent = downDistanceLabel(s.down, s.yardsToGo);
  const los = root.querySelector('.gsn-scorebug__los');
  if (los) los.textContent = losLabel(s.los, s.possession);

  const bribe = root.querySelector('[data-testid="bribe-badge"]');
  if (bribe) {
    const bribed = s.ref.isBribed ? s.ref.bribedBy : null;
    bribe.setAttribute('data-active', String(bribed !== null));
    if (bribed) {
      bribe.removeAttribute('data-kind');
      const id = (f: string): FactionId => f.toLowerCase() as FactionId;
      const briber = id(s.roster[bribed].faction);
      const victim = id(s.roster[bribed === 'home' ? 'away' : 'home'].faction);
      bribe.textContent = `BRIBED REF · ${factionName(briber)} paid · flags ${factionName(victim)}`;
    } else if (s.ref.huntedBy) {
      // Kill Ref: the hunt is visible on the same badge until the whistle resolves it.
      const hunter = s.roster[s.ref.huntedBy].faction.toLowerCase() as FactionId;
      bribe.setAttribute('data-active', 'true');
      bribe.setAttribute('data-kind', 'hunt');
      bribe.textContent = `REF HUNT · ${factionName(hunter)} is hunting the Necro-Ref`;
    } else {
      bribe.removeAttribute('data-kind');
      bribe.textContent = '';
    }
  }
}

/** Render the Genesis huddle overlay into `#huddle` (or clear it) with a change
 *  fingerprint so a redundant frame does not rebuild the DOM. Mutates
 *  `hudState.huddleFingerprint` to the new fingerprint. */
export function syncHuddle(doc: Document, s: HudState): void {
  const host = doc.getElementById('huddle');
  if (!host) return;
  if (s.mode !== 'PICK') {
    host.replaceChildren();
    host.hidden = true;
    s.huddleFingerprint = '';
    return;
  }
  // CPU offense: show a single non-interactive card naming the called play. The
  // fingerprint is keyed on the play id so a new down's play rebuilds the overlay.
  if (s.cpuPlayId) {
    const play = getOffensePlay(s.cpuPlayId);
    const nasty = s.cpuNasty ? NASTY_INFO[s.cpuNasty].name : undefined;
    const fingerprint = `cpu:${s.cpuPlayId}:${s.cpuNasty ?? ''}`;
    if (fingerprint === s.huddleFingerprint) return;
    s.huddleFingerprint = fingerprint;
    host.replaceChildren(
      buildCpuHuddleOverlay({
        playName: play.name,
        kind: play.kind,
        formation: play.formation,
        ...(nasty ? { nasty } : {}),
      }),
    );
    host.hidden = false;
    return;
  }
  const cat = catalogForDown(s.session.down);
  const team = choosingTeam(s);
  const isP2 = twoPlayer(s) && team === 'away';
  const plays = cat.map((p, i) => ({
    label: (isP2 ? (['Z', 'X', 'C'] as const) : (['A', 'B', 'C'] as const))[i]!,
    name: p.label,
    kind: p.kind,
    formation: p.kind === 'PASS' ? 'SHOTGUN' : 'I-FORM',
  }));
  const availableNasties = huddleDrawerEntries(s.session, team);
  const formations = [...new Set(plays.map((p) => p.formation))];
  const player = twoPlayer(s) ? playerHint(s.controllers!, team) : undefined;
  const fingerprint = JSON.stringify({
    down: s.session.down,
    plays: cat.map((p) => p.id),
    formations,
    nasties: availableNasties,
    player,
  });
  if (fingerprint === s.huddleFingerprint) return;
  s.huddleFingerprint = fingerprint;

  host.replaceChildren(
    buildHuddleOverlay({ formations, plays, availableNasties, ...(player ? { player } : {}) }),
  );
  host.hidden = false;
}

/** Drawer rows for the human side: one per menu slot with its remaining half charge.
 *  `playKind` null = play not chosen yet (huddle) → list both Pumpkin (pass) and Dynamite (run). */
export function drawerEntries(
  session: GameSession,
  playKind: PlayKind | null,
  team: TeamId = 'home',
): NastyDrawerEntry[] {
  const side = session.possession === team ? 'OFFENSE' : 'DEFENSE';
  const rows: NastyDrawerEntry[] = [];
  const menus =
    side === 'OFFENSE' && playKind === null
      ? [nastyMenu('OFFENSE', 'PASS'), nastyMenu('OFFENSE', 'RUN')]
      : [nastyMenu(side, playKind)];
  for (const menu of menus) {
    menu.forEach((kind, i) => {
      if (rows.some((r) => r.kind === kind)) return;
      const note =
        playKind === null && i === 0 ? (kind === 'PUMPKIN_BOMB_PASS' ? 'pass' : 'run') : undefined;
      rows.push({
        kind,
        slot: (['A', 'B', 'C'] as const)[i]!,
        charges: session.charges.available(team, kind, session.half) ? 1 : 0,
        ...(note ? { note } : {}),
      });
    });
  }
  return rows;
}

function huddleDrawerEntries(session: GameSession, team: TeamId = 'home'): NastyDrawerEntry[] {
  return drawerEntries(session, null, team);
}

/** In-canvas NASTY callout + pre-snap dirty-tricks drawer (hidden outside PRE_SNAP). */
export function syncNastyOverlay(doc: Document, s: HudState): void {
  const callout = doc.getElementById('nasty-callout');
  if (callout) {
    const text = s.nastyNotice ?? '';
    callout.hidden = text === '';
    callout.textContent = text;
    callout.setAttribute('data-kind', s.nastyNoticeKind ?? '');
  }
  const host = doc.getElementById('nasty-presnap-drawer');
  if (!host) return;
  if (s.mode !== 'PRE_SNAP') {
    host.replaceChildren();
    host.hidden = true;
    return;
  }
  const chooser = choosingTeam(s);
  const id = s.session.possession === chooser ? s.session.selectedOffensePlayId : null;
  const kind = id ? getOffensePlay(id).kind : null;
  const entries = drawerEntries(s.session, kind, chooser);
  const fp = JSON.stringify(entries);
  if (host.getAttribute('data-fp') === fp && !host.hidden) return;
  host.setAttribute('data-fp', fp);
  host.replaceChildren(buildNastyDrawer(entries, 'nasty-presnap-drawer-list'));
  host.hidden = false;
}
