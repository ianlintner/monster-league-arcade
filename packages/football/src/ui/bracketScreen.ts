/**
 * GSN 66.6 Monster Bowl bracket screen (ML-LEAGUE ticket 6).
 *
 * Pure DOM presentation over a `BowlRun` snapshot: it never mutates run state.
 * Both semis, the final and the Hole of Flame ceremony are rendered from the
 * bracket machine's data; the page owns the buttons' side effects.
 */
import { KEY_MAPS } from '@monster-league/shared-core';
import { el } from '@monster-league/shared-core/ui';
import type { BowlRun } from '../modes/bowlRun';
import type { BracketSlotId, BracketTeam } from '../modes/MonsterBowl';

export interface BracketScreenOptions {
  host: HTMLElement;
  run: BowlRun;
  win?: Window;
  /** A saved run being resumed after reload changes the primary action. */
  resume?: boolean;
  onPrimary: () => void;
  onSecondary: () => void;
}

export interface BracketScreenHandle {
  element: HTMLElement;
  close: () => void;
}

const SLOT_LABEL: Record<BracketSlotId, string> = {
  'semi-1': 'SEMIFINAL 1',
  'semi-2': 'SEMIFINAL 2',
  championship: 'CHAMPIONSHIP',
};

interface Matchup {
  home: BracketTeam | null;
  away: BracketTeam | null;
}

function matchup(run: BowlRun, slot: BracketSlotId): Matchup {
  if (slot === 'semi-1')
    return { home: run.bowl.semifinals[0]?.[0] ?? null, away: run.bowl.semifinals[0]?.[1] ?? null };
  if (slot === 'semi-2')
    return { home: run.bowl.semifinals[1]?.[0] ?? null, away: run.bowl.semifinals[1]?.[1] ?? null };
  const winner = (s: BracketSlotId): BracketTeam | null => run.bowl.winners[s] ?? null;
  return { home: winner('semi-1'), away: winner('semi-2') };
}

function scoreFor(run: BowlRun, slot: BracketSlotId, side: 'home' | 'away'): string {
  const result = run.results.find((entry) => entry.slot === slot);
  if (!result) return '—';
  return String(side === 'home' ? result.homeScore : result.awayScore);
}

function teamRow(
  run: BowlRun,
  slot: BracketSlotId,
  team: BracketTeam | null,
  side: 'home' | 'away',
): HTMLElement {
  const row = el('div', 'gsn-bracket__team');
  const you = team?.factionId === run.humanFaction;
  if (you) row.classList.add('is-you');
  row.dataset.you = String(you);
  row.append(
    el('span', 'gsn-bracket__seed', team ? String(team.seed).padStart(2, '0') : '??'),
    el('span', 'gsn-bracket__name', team?.name ?? 'TBD'),
    el('span', 'gsn-bracket__score', scoreFor(run, slot, side)),
  );
  return row;
}

function matchCard(run: BowlRun, slot: BracketSlotId): HTMLElement {
  const card = el('section', 'gsn-bracket__match');
  card.dataset.testid = `bracket-${slot}`;
  card.append(
    el('header', 'gsn-bracket__match-head', SLOT_LABEL[slot]),
    teamRow(run, slot, matchup(run, slot).home, 'home'),
    teamRow(run, slot, matchup(run, slot).away, 'away'),
  );
  return card;
}

function primaryLabel(run: BowlRun, resume: boolean): string {
  if (resume) return 'RESUME MONSTER BOWL';
  if (run.stage === 'eliminated') return 'SIMULATE REST';
  if (run.stage === 'complete') return 'NEW BOWL';
  return 'PLAY NEXT MATCH';
}

function secondaryLabel(run: BowlRun, resume: boolean): string | null {
  if (resume) return 'ABANDON';
  if (run.stage === 'complete') return null;
  return 'NEW BOWL';
}

function ceremony(run: BowlRun): HTMLElement | null {
  if (!run.bowl.champion) return null;
  const panel = el('section', 'gsn-bracket__champion');
  panel.dataset.testid = 'bracket-champion';
  panel.append(
    el('span', 'gsn-bracket__brand', 'HOLE OF FLAME'),
    el('h2', 'gsn-bracket__champion-name', `${run.bowl.champion.name} — CHAMPION`),
    el('p', 'gsn-bracket__champion-line', `Runner-up: ${run.bowl.runnerUp?.name ?? '—'}`),
  );
  const mvp = run.bowl.mvp;
  if (mvp) {
    const award = el('p', 'gsn-bracket__mvp');
    award.dataset.testid = 'bracket-mvp';
    award.textContent = `MVP: ${mvp.playerName} (${mvp.stat} pts)`;
    panel.append(award);
  }
  return panel;
}

/** Mount the bracket into `host` (normally the football page's `#setup`). */
export function mountBracketScreen(opts: BracketScreenOptions): BracketScreenHandle {
  const win = opts.win ?? window;
  const run = opts.run;
  const screen = el('section', 'gsn-bracket');
  screen.dataset.testid = 'bracket-screen';
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', 'Monster Bowl bracket');

  const head = el('header', 'gsn-bracket__head');
  head.append(
    el('span', 'gsn-bracket__brand', 'GSN 66.6'),
    el('h1', 'gsn-bracket__title', 'MONSTER BOWL'),
  );
  const stage = el('p', 'gsn-bracket__stage');
  stage.dataset.testid = 'bracket-stage';
  stage.textContent =
    run.stage === 'complete'
      ? 'TOURNAMENT COMPLETE'
      : run.stage === 'eliminated'
        ? 'ELIMINATED · THE FIELD PLAYS ON'
        : opts.resume
          ? 'SAVED RUN · RESUME'
          : run.stage === 'final'
            ? 'CHAMPIONSHIP MATCH'
            : 'SEMIFINALS';
  head.append(stage);
  screen.append(head);

  const rounds = el('div', 'gsn-bracket__rounds');
  rounds.append(matchCard(run, 'semi-1'), matchCard(run, 'semi-2'), matchCard(run, 'championship'));
  screen.append(rounds);

  const crown = ceremony(run);
  if (crown) screen.append(crown);

  const actions = el('div', 'gsn-bracket__actions');
  const map = KEY_MAPS[0];
  const primary = el('button', 'gsn-bracket__button gsn-bracket__button--primary');
  primary.type = 'button';
  primary.dataset.testid = 'bracket-primary';
  primary.dataset.action = opts.resume ? 'resume' : run.stage;
  primary.append(
    el('span', undefined, primaryLabel(run, opts.resume ?? false)),
    el('small', undefined, 'J / SPACE'),
  );
  primary.addEventListener('click', opts.onPrimary);
  actions.append(primary);

  const secondaryText = secondaryLabel(run, opts.resume ?? false);
  if (secondaryText) {
    const secondary = el('button', 'gsn-bracket__button');
    secondary.type = 'button';
    secondary.dataset.testid = 'bracket-secondary';
    secondary.dataset.action = opts.resume ? 'abandon' : 'new-bowl';
    secondary.append(el('span', undefined, secondaryText), el('small', undefined, 'K'));
    secondary.addEventListener('click', opts.onSecondary);
    actions.append(secondary);
  }
  screen.append(actions);
  screen.append(
    el('footer', 'gsn-bracket__foot', 'A 4-team bracket · one human team · GSN 66.6 broadcast'),
  );

  let closed = false;
  function onKey(event: KeyboardEvent): void {
    if (closed || event.repeat) return;
    if (map.A.includes(event.code)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      opts.onPrimary();
    } else if (map.B.includes(event.code)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (secondaryText) opts.onSecondary();
    }
  }
  win.addEventListener('keydown', onKey, true);

  opts.host.replaceChildren(screen);
  primary.focus({ preventScroll: true });
  return {
    element: screen,
    close(): void {
      if (closed) return;
      closed = true;
      win.removeEventListener('keydown', onKey, true);
      screen.remove();
    },
  };
}
