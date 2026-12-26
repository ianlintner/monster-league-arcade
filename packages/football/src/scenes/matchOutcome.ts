/**
 * matchOutcome — the play-over result commit, banner and presentation helpers
 * for `MatchScene`'s live play. Extracted verbatim from the former scene
 * methods; these operate on the shared `MatchRuntime` surface (same names,
 * order and arithmetic) and are called by `matchSim` (whistle / pass landing /
 * kick) and `matchController.updateMode` (banner tick). Owns no state.
 */
import type { GameSession, HazardHit } from '../sim/index';
import { projectActor } from '../field/fieldMapper';
import { projectToScreen, toPhaserColor } from '@monster-league/shared-core';
import { detailForKind, type MatchRuntime } from './matchController';
import { CARNAGE_LIMIT } from '../sim/Roster';
import { kickShake } from './cameraRig';
import {
  bannerKindForText,
  buildBroadcastBanner,
  buildPatOverlay,
  buildResultCard,
} from '../ui/hud';
import { claimBowlCompletion } from '../modes/bowlHandoff';
import { tallySnap } from '../modes/bowlRun';
import { resolveScrambleOutcome } from '../field/PlayOrchestrator';
import { CONTROLLERS_1P, isCpuControlled, TEAMS } from './playerControl';

/** Interactive extra-point decision after a human-scored touchdown. */
export interface PatChoice {
  /** Team that scored (and whose player owns the A/B keys). */
  team: 'home' | 'away';
  /** Seconds left before the choice auto-resolves to a kick. */
  remaining: number;
  /** The overlay node for this choice, so updates never alias another PAT. */
  overlay?: HTMLElement | null;
}

/** Human PAT choices default to KICK after this many seconds (no e2e deadlock). */
export const PAT_TIMEOUT_SECONDS = 5;

/** Show the play-over banner and enter the BANNER presentation state. */
export function showBanner(s: MatchRuntime, text: string): void {
  s.bannerText = text;
  s.bannerKind = bannerKindForText(text);
  s.bannerTimer = 2.2;
  s.mode = 'BANNER';
  renderKineticBanner(s, text);
}

/** Rebuild the `#banner` node as an animated GSN 66.6 broadcast banner. */
function renderKineticBanner(s: MatchRuntime, text: string): void {
  const host = document.getElementById('banner');
  if (!host) return;
  host.replaceChildren(buildBroadcastBanner(s.bannerKind, detailForKind(s.bannerKind, text)));
}

/** Read the just-committed snap's damage/casualties into floating popups. */
export function collectDamageAndCasualties(s: MatchRuntime): void {
  const r = s.session.lastResult;
  if (!r) return;
  for (const d of r.damage) {
    const actor = s.live?.actors.find((a) => a.slot === d.slot && a.team === d.team);
    if (!actor) continue;
    const f = projectActor(actor.x, actor.y, s.liveLos);
    const p = projectToScreen(f.x, f.y);
    s.damagePopups.push({
      x: p.x,
      y: p.y - 22,
      text: `-${d.dealt}`,
      color: toPhaserColor('VAMPIRE_CRIMSON'),
      ttl: 1.4,
    });
  }
  for (const c of r.casualties) {
    const actor = s.live?.actors.find((a) => a.slot === c.slot && a.team === c.team);
    if (!actor) continue;
    const f = projectActor(actor.x, actor.y, s.liveLos);
    const p = projectToScreen(f.x, f.y);
    s.casualties.push({
      id: actor.id,
      x: p.x,
      y: p.y,
      ttl: 2.0,
      label: `${c.name} LIQUIDATED!`,
    });
    // Presentation: a casualty kills the victim — the sprite plays its death
    // pose while the red/bone bloom settles (Colour commentary handles the rest).
    // Key the presentation state by the resolved *actor id* (a slot id like
    // home-RB1), not the raw roster id (`c.playerId` is home-1), so drawActor's
    // lookup by actor id actually selects the victim's casualty_death animation.
    const pres = s.presentation.get(actor.id) ?? {};
    pres.dead = true;
    s.presentation.set(actor.id, pres);
  }
  // One casualty short of an automatic forfeit: warn once per team per match.
  // The casualty voice from `playResult` already names the fallen player, so the
  // warning adds an urgent buzzer from the same audio sink rather than a new clip.
  for (const team of ['home', 'away'] as const) {
    if (s.session.roster[team].casualties !== CARNAGE_LIMIT - 1) continue;
    if (s.forfeitWarned.has(team)) continue;
    s.forfeitWarned.add(team);
    s.audio?.playForfeitWarning();
  }
  if (r.fumble) {
    const carrier = s.live?.carrier;
    // A fumble knocks the ball loose: no field actor carries it, so the carried
    // sprite must vanish (the loose-ball overlay takes over in drawOverlays).
    s.ballHolderId = null;
    if (carrier) {
      const f = projectActor(carrier.x, carrier.y, s.liveLos);
      const p = projectToScreen(f.x, f.y);
      s.looseBall = { x: p.x, y: p.y, ttl: 2.0 };
    }
  }
}

/** Commit the live-play result into the session and show the play-over banner. */
export function commitOutcome(s: MatchRuntime): void {
  const r = s.liveResult!;
  // The live carrier's final downfield position IS the gain from scrimmage;
  // keep it fractional so GameSession classifies TDs/safeties exactly. Pass the
  // out-of-bounds whistle through so the session stops the clock and skips
  // tackle damage / contact fumbles on an untouched sideline exit.
  const yards = r.finalX;
  const snap: {
    force: {
      yards: number;
      outOfBounds?: boolean;
      tackleDamage?: number;
      fumble?: boolean;
      sacked?: boolean;
      qbRun?: boolean;
    };
    hazards?: HazardHit[];
  } = {
    force: { yards, outOfBounds: r.outOfBounds },
  };
  // Tackle damage: the tackler's rating naively scales a base hit.
  if (r.tackler) snap.force.tackleDamage = 6 + Math.floor(8 * 0.5);

  // Pass plays that end at the whistle with no ball in flight are a QB scramble:
  // the QB never threw, so the down must be committed as a sack (tackled behind
  // the LOS), an incomplete (out of bounds behind the LOS, preserving the measured
  // loss so the next snap backs up the actual distance), or a run with the QB as
  // carrier (past the LOS, keeping the positive gain). Delegating to the pure
  // `resolveScrambleOutcome` keeps this scene→session mapping unit-testable.
  if (s.isPassPlay && r.outcome.kind === 'WHISTLE') {
    const scramble = resolveScrambleOutcome({
      finalX: r.finalX,
      outOfBounds: r.outOfBounds,
      outcome: r.outcome,
    });
    if (scramble.sacked) snap.force.sacked = true;
    if (scramble.qbRun) snap.force.qbRun = true;
    snap.force.yards = scramble.yards;
  }

  if (s.pendingHazardHits.length > 0) snap.hazards = [...s.pendingHazardHits];
  const res = s.session.snap(snap as Parameters<GameSession['snap']>[0]);
  const bowl = s.bowl;
  if (bowl) {
    bowl.tally = tallySnap(
      bowl.tally,
      {
        touchdown: res.touchdown,
        scoringTeam: res.scoringTeam,
        kind: res.kind,
        casualties: res.casualties.map((casualty) => ({ team: casualty.team })),
      },
      {
        home: s.session.roster.home.faction.toLowerCase() as Parameters<
          typeof tallySnap
        >[2]['home'],
        away: s.session.roster.away.faction.toLowerCase() as Parameters<
          typeof tallySnap
        >[2]['away'],
      },
    );
  }
  showBanner(s, res.banner);
  s.audio?.playResult(res, Boolean(r.tackler));
  if (r.tackler) kickShake(s.shake, 'TACKLE');
  if (res.casualties.length > 0) kickShake(s.shake, 'CASUALTY');
  collectDamageAndCasualties(s);

  // Presentation for the play-over roll: the tackled carrier drops into a
  // knockdown, the scoring carrier celebrates, and the tackler celebrates the
  // stop. These persist only until the next down's formation is prepared.
  const carrierId = s.live?.carrier.id;
  if (carrierId) {
    const pres = s.presentation.get(carrierId) ?? {};
    if (r.touchdown) pres.celebrating = true;
    else if (r.tackler) pres.downed = true;
    s.presentation.set(carrierId, pres);
  }
  if (r.tackler) {
    // `r.tackler` is the tackler's *actor id* (`away-DL1`), not its slot:
    // `LivePlay` records `nearest.id` (LivePlay.ts:492). Match against `a.id`
    // so the tackler's stop celebration lands on the defender sprite.
    const tackler = s.live?.actors.find((a) => a.id === r.tackler && a.side === 'DEFENSE');
    if (tackler) {
      const tacklerPres = s.presentation.get(tackler.id) ?? {};
      tacklerPres.celebrating = true;
      s.presentation.set(tackler.id, tacklerPres);
    }
  }
}

export function updateBanner(s: MatchRuntime, dt: number): void {
  // Human-scored TD: the PAT choice owns the frame until the player picks A/B
  // or the 5-second countdown defaults to a kick. No session phase changes
  // happen in this branch, so CPU-scored TDs and automated tests never stall.
  if (s.patChoice) {
    updatePatChoice(s, dt);
    return;
  }
  // Terminal game: the result card stays up; START (P) or C (L) starts a fresh
  // match once the short lockout lapses (so a stray tap from the final play
  // cannot skip the result).
  if (s.gameOver) {
    s.bannerTimer -= dt;
    if (s.bannerTimer > 0) return;
    if (s.bowl) {
      // Bowl result: A/START/C (or the card's button) returns to the bracket.
      // There is deliberately no abandon key here: K means "change teams" in
      // exhibition, and the bracket's own Abandon action is explicit.
      const human = TEAMS.find((team) => !isCpuControlled(s.controllers, team));
      if (!human) return;
      if (s.pressedBtn('A', human) || s.pressedBtn('START', human) || s.pressedBtn('C', human)) {
        bowlComplete(s);
      }
      return;
    }
    // CHANGE TEAMS (B) is checked first: on main, B alone navigated back to the
    // setup screen and the result card still advertises "[K=B]". Accept B from
    // any human team (P2's K included in 2P); a CPU-controlled team never does.
    // It must precede the START/C restart branch so a bare B is not swallowed.
    const changeTeam = TEAMS.find(
      (team) => !isCpuControlled(s.controllers, team) && s.pressedBtn('B', team),
    );
    if (changeTeam) {
      changeTeams();
      return;
    }
    // The FINAL prompt is composed from `choosingTeam(s)`: in 2P that can be
    // P2, so its advertised Enter/C must restart just like P1's P/L. Accept
    // the keys from every human team; a CPU-controlled team never restarts.
    const restartTeam = TEAMS.find(
      (team) =>
        !isCpuControlled(s.controllers, team) &&
        (s.pressedBtn('START', team) || s.pressedBtn('C', team)),
    );
    if (!restartTeam) return;
    s.restartMatch();
    return;
  }
  s.bannerTimer -= dt;
  if (s.bannerTimer > 0) return;

  // A human-scored touchdown leaves the session in EXTRA_POINT after the TD
  // banner is dismissed. Offer the A (kick) / B (go for 2) choice instead of
  // silently kicking; CPU-scored TDs still auto-resolve in settleToNextHuddle.
  if (s.session.phase === 'EXTRA_POINT') {
    const scorer = s.session.possession;
    if (!isCpuControlled(s.controllers ?? CONTROLLERS_1P, scorer)) {
      startPatChoice(s, scorer);
      return;
    }
  }

  // A carnage forfeit (or a final-play snap) may already have left the session in
  // GAME_OVER; `dismissBanner()` throws outside PLAY_OVER_BANNER, so only dismiss
  // when a play-over banner is actually pending.
  if (s.session.phase === 'PLAY_OVER_BANNER') s.session.dismissBanner();
  // Dismissing the TD banner is what actually moves the session into
  // EXTRA_POINT. Check again here so a human-scored TD gets the A/B choice
  // instead of falling through to the auto-kick loop in settleToNextHuddle.
  if (!s.gameOver && s.session.phase === 'EXTRA_POINT') {
    const scorer = s.session.possession;
    if (!isCpuControlled(s.controllers ?? CONTROLLERS_1P, scorer)) {
      startPatChoice(s, scorer);
      return;
    }
  }
  settleToNextHuddle(s);
}

/** Key caps advertised by the PAT overlay for the scoring team's player. */
function patKeys(team: PatChoice['team']): { kickKey: string; twoKey: string } {
  return team === 'away' ? { kickKey: 'Z', twoKey: 'X' } : { kickKey: 'J', twoKey: 'K' };
}

/** Show the interactive PAT choice after a human-scored TD. */
export function startPatChoice(s: MatchRuntime, team: PatChoice['team']): void {
  if (s.patChoice) return;
  const choice: PatChoice = { team, remaining: PAT_TIMEOUT_SECONDS, overlay: null };
  s.patChoice = choice;
  const host = document.getElementById('banner');
  if (!host) return;
  const overlay = buildPatOverlay({
    ...patKeys(team),
    seconds: PAT_TIMEOUT_SECONDS,
    // One-shot: a pointer tap wins immediately; a second pointer/click pair or
    // a keyboard edge on the same frame can never resolve the PAT twice.
    onChoice: (kind) => {
      if (s.patChoice === choice) resolvePatChoice(s, kind);
    },
  });
  overlay.id = 'pat-choice';
  choice.overlay = overlay;
  host.append(overlay);
}

/** Tick the 5-second countdown and resolve the choice from A/B or timeout. */
export function updatePatChoice(s: MatchRuntime, dt: number): void {
  const choice = s.patChoice;
  if (!choice) return;
  const countdown = choice.overlay?.querySelector('[data-testid="pat-countdown"]');
  const seconds = Math.max(0, Math.ceil(choice.remaining));
  if (countdown) countdown.textContent = `AUTO-KICK IN ${seconds}…`;

  let kind: 'KICK' | 'CONVERSION' | null = null;
  if (s.pressedBtn('A', choice.team)) kind = 'KICK';
  else if (s.pressedBtn('B', choice.team)) kind = 'CONVERSION';
  if (kind === null) {
    choice.remaining -= dt;
    if (choice.remaining <= 0) kind = 'KICK';
  }
  if (kind) resolvePatChoice(s, kind);
}

/** Commit the extra point through `GameSession` and show its result banner. */
export function resolvePatChoice(s: MatchRuntime, kind: 'KICK' | 'CONVERSION'): void {
  if (!s.patChoice) return;
  if (s.session.phase !== 'EXTRA_POINT') {
    s.patChoice = null;
    return;
  }
  const { good } = s.session.extraPoint(kind);
  const overlay = s.patChoice.overlay ?? null;
  s.patChoice = null;
  // A pointer tap may have focused a card (or any earlier control). Blur it
  // before the banner swaps `#banner`'s children, so no keyboard activation is
  // swallowed by a detached node on the next press.
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
  overlay?.remove();
  document.getElementById('pat-choice')?.remove();
  const text =
    kind === 'KICK'
      ? good
        ? 'EXTRA POINT GOOD! +1'
        : 'PAT FAILED!'
      : good
        ? '2-PT CONVERSION GOOD! +2'
        : '2-PT CONVERSION FAILED!';
  showBanner(s, text);
  s.bannerKind = 'NEUTRAL';
  s.audio?.play({
    sfx: good ? ['crowd-roar'] : ['crowd-groan'],
    voice: good ? 'its-good' : null,
  });
}

/**
 * The between-plays game clock (`GameSession.tickPlayClock`) can expire a quarter while the
 * scene is still in a huddle / pre-snap — no banner follows, so `updateBanner` never runs
 * and the session would sit in QUARTER_END / HALFTIME (or an unrendered GAME_OVER) forever,
 * freezing the match. Run the same wind-down here. Returns true when it acted.
 */
/**
 * A result banner (the extra-point outcome, say) that is still counting down when
 * the session has already entered a period-end phase. `updateBanner` owns it until
 * `bannerTimer` runs out — otherwise the break or final card would replace the
 * result on the very next frame after a last-snap touchdown.
 *
 * Only a banner that is NOT the period announcement itself qualifies: once
 * `announcePeriodEnd` has put its banner up (`periodAnnounced === quarter`), the
 * next wind-down advances the period as before.
 */
function holdingResultBanner(s: MatchRuntime): boolean {
  if (s.mode !== 'BANNER' || s.bannerTimer <= 0) return false;
  return s.periodAnnounced !== s.session.quarter || s.patChoice !== null;
}

export function settleExpiredPeriod(s: MatchRuntime): boolean {
  const phase = s.session.phase;
  const expired =
    phase === 'QUARTER_END' || phase === 'HALFTIME' || (phase === 'GAME_OVER' && !s.gameOver);
  if (!expired) return false;
  // A pending human PAT choice or a still-counting result banner owns the screen:
  // let it finish before announcing the break or showing the final card.
  if (s.patChoice || holdingResultBanner(s)) return false;
  settleToNextHuddle(s);
  return true;
}

/** Seconds a quarter-end or half-time banner stays up. */
const PERIOD_BANNER_SECONDS = 3;

/**
 * Tell the player why the drive just stopped. Without this a half ended with the ball
 * changing hands and moving to the 25 with no explanation. Returns true when it put the
 * banner up; the next wind-down for the same quarter then advances the period.
 */
function announcePeriodEnd(s: MatchRuntime): boolean {
  const { phase, quarter, score, roster } = s.session;
  if (s.periodAnnounced === quarter) return false;
  s.periodAnnounced = quarter;
  const line = `${roster.home.faction} ${score.home} — ${score.away} ${roster.away.faction}`;
  showBanner(
    s,
    phase === 'HALFTIME'
      ? `HALF TIME · ${line} · ${roster[s.session.secondHalfReceiver].faction} get the ball`
      : `END OF Q${quarter} · ${line}`,
  );
  s.bannerTimer = PERIOD_BANNER_SECONDS;
  return true;
}

function settleToNextHuddle(s: MatchRuntime): void {
  // Never let a period wind-down collapse a pending human PAT choice into an
  // automatic kick; `updateBanner` owns that decision until A/B or timeout.
  if (s.patChoice && s.session.phase === 'EXTRA_POINT') return;
  // Collapse extra-point / kickoff / period wind-downs to the next huddle. A
  // quarter-ending snap transitions to QUARTER_END or HALFTIME, which need an
  // explicit `advancePeriod()` (its halftime kickoff then resolves through this
  // same loop) before another play can be offered.
  let guard = 0;
  while (s.session.phase !== 'HUDDLE_PLAYCALL' && s.session.phase !== 'GAME_OVER' && guard++ < 12) {
    if (s.session.phase === 'EXTRA_POINT') s.session.extraPoint('KICK');
    else if (s.session.phase === 'KICKOFF') s.session.kickoff({ touchback: true });
    else if (s.session.phase === 'PLAY_OVER_BANNER') s.session.dismissBanner();
    else if (s.session.phase === 'QUARTER_END' || s.session.phase === 'HALFTIME') {
      if (announcePeriodEnd(s)) return;
      s.session.advancePeriod();
    } else break;
  }

  // After a terminal snap the session is GAME_OVER and no further play can be
  // selected; leaving it in PICK would let `selectPlays()` throw on the next down.
  s.live = null;
  s.liveResult = null;
  s.gameOver = s.session.phase === 'GAME_OVER';
  s.mode = s.gameOver ? 'BANNER' : 'PICK';
  // A completed down must forget the CPU's call so the next CPU down re-runs the
  // AI coach fresh (correct PUNT/FIELD_GOAL on 4th, rebuilt "CPU OFFENSE"
  // overlay, restored huddle beat). Leaving `cpuPlayId` set would make
  // `updatePick` confirm the stale play id immediately on the next down.
  s.cpuPlayId = null;
  s.cpuNasty = null;
  s.cpuHuddleClock = 0;
  s.cpuSnapClock = 0;
  s.cpuPassClock = 0;
  // A terminal game swaps the play banner for the final-result card (inside the
  // viewport) and pins it; a short lockout guards against an accidental restart.
  if (s.gameOver) {
    s.bannerTimer = RESTART_LOCKOUT_SECONDS;
    renderResultCard(s);
  }
}

/** Seconds the result card ignores restart input after it appears. */
const RESTART_LOCKOUT_SECONDS = 0.6;

/** Reload to the setup screen (without URL params) from the result card. */
export function changeTeams(): void {
  try {
    window.localStorage.removeItem('mla.football.skipSetup');
  } catch {
    /* storage disabled: the URL still has no setup params */
  }
  window.location.assign(new URL('.', window.location.href).pathname);
}

/** Report the bowl result once, then hand the screen back. */
function bowlComplete(s: MatchRuntime): void {
  const bowl = s.bowl;
  if (!bowl || !claimBowlCompletion(bowl)) return;
  bowl.onComplete({
    slot: bowl.slot,
    homeScore: s.session.score.home,
    awayScore: s.session.score.away,
    tally: { ...bowl.tally },
  });
}

/** Replace the `#banner` content with the final-result card. */
function renderResultCard(s: MatchRuntime): void {
  const host = document.getElementById('banner');
  if (!host) return;
  const { winner, endReason, forfeitLoser, score, roster } = s.session;
  host.replaceChildren(
    buildResultCard(
      {
        winner,
        homeScore: score.home,
        awayScore: score.away,
        homeName: roster.home.faction,
        awayName: roster.away.faction,
        reason: endReason,
        forfeitLoser,
        mode: s.bowl ? 'bowl' : 'exhibition',
      },
      s.bowl ? () => bowlComplete(s) : changeTeams,
    ),
  );
}
