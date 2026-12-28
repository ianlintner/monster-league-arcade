/**
 * MatchController — the live-play mode state machine for `MatchScene`.
 * Extracted verbatim from the scene so the scene class shrinks under the
 * ~400-line ceiling (ARCHITECTURE.md) without any behaviour change: the
 * controller owns no state itself; it reads and writes the scene through the
 * typed `MatchRuntime` surface below, with the same names, order and arithmetic.
 * The frame-by-frame sim loop (matchSim), outcome commit/banner (matchOutcome)
 * and this state machine together replace the former scene methods.
 */
import type { GameSession, HazardHit, NastyKind, TeamId } from '../sim/index';
import { getOffensePlay } from '../sim/index';
import { FACTIONS, type ArcadeButton, type InputSnapshot } from '@monster-league/shared-core';
import { buildLivePlayInput } from '../field/fieldMapper';
import { LivePlay, type LivePlayResult } from '../field/LivePlay';
import type { HazardManager } from '../field/HazardManager';
import { NastyFieldEffects } from '../field/NastyFieldEffects';
import { bannerKindForText, type BannerKind } from '../ui/hud';
import type { BowlHandoff } from '../modes/bowlHandoff';
import type { ActorAnimation, ActorPresentationState } from './spriteRenderer';
import { INITIAL_SHAKE, type CameraShake } from './cameraRig';
import { updateLive, commitPass } from './matchSim';
import { settleExpiredPeriod, updateBanner } from './matchOutcome';
import type { PatChoice } from './matchOutcome';
import { cpuOnOffense, cpuCallOffense } from './cpuOpponent';
import { DIFFICULTY_TUNING, type MatchDifficulty } from './matchSetup';
import { assignDefaultDefender } from './defenseInput';
import { CONTROLLERS_1P, activeTeamFor, opponentOf, type ControllerMap } from './playerControl';
import {
  cpuCallNasty,
  menuOpen,
  resetRouter,
  tickNotice,
  updateRouter,
  type PreSnapRuntime,
} from './preSnapRouter';

export type PlayKind = 'RUN' | 'PASS' | 'PUNT' | 'FIELD_GOAL';

/** Three human-selectable plays (A/B/C) — two runs and one pass. */
export const PLAY_CATALOG: ReadonlyArray<{ id: string; label: string; kind: PlayKind }> = [
  { id: 'INSIDE_GORE_RUN', label: 'Inside Gore Run', kind: 'RUN' },
  { id: 'COFFIN_SWEEP', label: 'Coffin Sweep', kind: 'RUN' },
  { id: 'QUICK_SLANTS', label: 'Quick Slants (Pass)', kind: 'PASS' },
];
/**
 * On 4th down the play call swaps to special teams: punt, field goal, or a
 * desperation run ("go for it"). This is what makes the KickMeter reachable —
 * the punter/kicker face the C-button timing meter instead of a live play.
 */
export const FOURTH_DOWN_CATALOG: ReadonlyArray<{ id: string; label: string; kind: PlayKind }> = [
  { id: 'PUNT', label: 'Punt', kind: 'PUNT' },
  { id: 'FIELD_GOAL', label: 'Field Goal', kind: 'FIELD_GOAL' },
  { id: 'INSIDE_GORE_RUN', label: 'Go For It (Run)', kind: 'RUN' },
];
export const DEFAULT_DEFENSE = 'BONE_CRUSH_BASE';

/** Play-over context used to write a detail line that adds to the headline. */
export type BannerContext = Pick<GameSession, 'score' | 'possession' | 'lastResult' | 'cfg'>;

function teamName(team: TeamId, ctx: BannerContext | undefined): string {
  if (!ctx) return team.toUpperCase();
  const faction = team === 'home' ? ctx.cfg.homeFaction : ctx.cfg.awayFaction;
  return (
    FACTIONS.find((f) => f.id.toLowerCase() === faction.toLowerCase())?.name.toUpperCase() ??
    faction.toUpperCase()
  );
}

/**
 * Flags to show in the banner body, formatted for appending after a ` · `.
 *
 * `GameSession.finishPlay` scores flags as `appliedYards = 0` ("they are
 * declined on scoring plays") and leaves them out of the headline. The body
 * must say the same thing: a scored-down flag is shown as DECLINED, and only
 * an assessed flag is shown as itself. Returns '' when there is nothing to say
 * (and whenever there is no committed `lastResult` to read penalties from).
 */
function flagsFor(ctx: BannerContext | undefined): string {
  const list = ctx?.lastResult?.penalties ?? [];
  if (list.length === 0) return '';
  const parts = list.map((p) => (p.appliedYards === 0 ? `${p.text} (DECLINED)` : p.text));
  return ` · ${parts.join(' · ')}`;
}

/** The play words inside a ref-kill headline, without its prefix or trailing flag text. */
function embeddedPlay(raw: string, ctx: BannerContext | undefined): string {
  const body = raw.replace(/^(REF LIQUIDATED|REF BASHING)!?\s*/i, '').trim();
  // `bannerFor` joins each flag's `text` with ' · ' and appends it to the
  // headline. Strip that exact suffix (longest first) rather than splitting on
  // every ' · ': a play's own words (e.g. "PUNT — TOUCHBACK") must survive.
  const suffixes = (ctx?.lastResult?.penalties ?? [])
    .map((p) => p.text)
    .sort((a, b) => b.length - a.length);
  for (const suffix of suffixes) {
    const marked = ` · ${suffix}`;
    if (body.endsWith(marked)) return body.slice(0, -marked.length).trim();
  }
  return body;
}

/**
 * Banner body line for a classified broadcast banner. It must add information
 * the headline does not already say — repeating `TOUCHDOWN! TOUCHDOWN!` (or
 * `INTERCEPTED! INTERCEPTED!`) reads like a broken ticker — while never dropping
 * the event itself: the control bar is hidden while a banner is up, so the body
 * is the only place a player can read `FIELD GOAL`, the penalty, or the pick.
 *
 * Classification uses the committed `lastResult`, not the raw headline (a ref
 * kill or a penalty prefixes it) and not `session.possession` alone (post-snap
 * possession is the recovering/intercepting side, not the throwing offense).
 * `lastResult.scoringTeam` is authoritative for scores.
 *
 * Flags are appended exactly once, by the call that owns the final line: a
 * `REF_LIQUIDATED` headline is classified through the same core with its own
 * `appendFlags` turned off, so the ref-kill branch adds them once at the end.
 */
export function detailForKind(kind: BannerKind, raw: string, ctx?: BannerContext): string {
  return bodyForKind(kind, raw, ctx, true);
}

function bodyForKind(
  kind: BannerKind,
  raw: string,
  ctx: BannerContext | undefined,
  appendFlags: boolean,
): string {
  const r = ctx?.lastResult;
  const score = ctx ? ` · ${ctx.score.home}-${ctx.score.away}` : '';
  const flags = appendFlags ? flagsFor(ctx) : '';
  switch (kind) {
    case 'TOUCHDOWN': {
      const scorer = r?.scoringTeam;
      if (!scorer) return `${raw.replace(/^TOUCHDOWN!?\s*/i, '').trim() || 'SIX POINTS!'}`;
      return ctx
        ? `${teamName(scorer, ctx)} SCORES${score}${flags}`
        : `${scorer.toUpperCase()} SCORES`;
    }
    case 'TURNOVER': {
      // The intercepting defender made the pick even when a Pumpkin Bomb blast
      // kills them and the offense recovers the loose ball (`turnover === false`).
      // Credit the defense for the play, then say who kept the ball.
      if (r?.kind === 'INTERCEPTION') {
        const pickedBy = r.defense;
        const recovery = r.turnover
          ? ''
          : ` · ${ctx ? teamName(r.offense, ctx) : 'OFFENSE'} RECOVERS`;
        return ctx
          ? `PICK BY ${teamName(pickedBy, ctx)}${recovery}${flags}`
          : r.turnover
            ? 'PICKED OFF!'
            : 'PICKED OFF, FUMBLED BACK!';
      }
      // Fourth-down stops are a turnover on downs; the defense takes over.
      if (r?.turnoverOnDowns) {
        return ctx
          ? `${teamName(r.defense, ctx)} TAKES OVER ON DOWNS${flags}`
          : 'TURNOVER ON DOWNS';
      }
      return ctx ? `${teamName(ctx.possession, ctx)} TAKES OVER${flags}` : 'TURNOVER';
    }
    case 'FUMBLE': {
      // A lost fumble flips possession, so post-snap possession is the team
      // that recovered it. A fumble the offense keeps has turnover === false
      // and stays with the offense that fumbled. Ignore a stale `possession`
      // fallback for a committed turnover: use the committed defense instead.
      const recoveredBy = r?.turnover ? (ctx?.possession ?? r?.defense) : r?.offense;
      return ctx
        ? `${teamName(recoveredBy ?? ctx.possession, ctx)} RECOVERS THE FUMBLE${flags}`
        : 'BALL ON THE GROUND';
    }
    case 'REF_LIQUIDATED': {
      // `bannerFor` prefixes the real play after the ref-kill banner, e.g.
      // "REF LIQUIDATED! INTERCEPTED! · 5 Yards — Ref Bashing". Classify that
      // embedded play through the same core with flags off, then append the
      // flags once at the end; the headline already says the ref went down.
      const play = embeddedPlay(raw, ctx);
      const innerKind = bannerKindForText(play);
      // Routine plays (a run, a sack, an incompletion) have no ref-specific
      // branch of their own, so hand NEUTRAL the full original line: it names
      // the side and keeps the trailing flag text to be replaced by `flags`.
      const detail =
        innerKind === 'NEUTRAL'
          ? bodyForKind('NEUTRAL', raw, ctx, false)
          : bodyForKind(innerKind, play, ctx, false);
      return `REF DOWN · ${detail}${flags}`;
    }
    case 'PENALTY':
      return raw;
    case 'HALFTIME':
    case 'QUARTER_END':
      // The banner head already says which break this is.
      return raw.replace(/^(HALF TIME|END OF Q\d) · /, '');
    case 'NASTY':
      return 'A dirty trick is in play.';
    case 'FORFEIT':
      return raw.replace(/^FORFEIT BY CARNAGE[!]?\s*/, '');
    case 'CASUALTY':
      return raw;
    case 'NEUTRAL': {
      // Scoring and routine plays land here; name the side involved and the
      // score when a score changed, instead of echoing the control-bar line.
      if (r?.safety) {
        const scorer = r.scoringTeam ?? r.defense;
        return ctx
          ? `${teamName(scorer, ctx)} SCORES A SAFETY${score}${flags}`
          : `SAFETY · NO POINTS`;
      }
      if (r?.fieldGoalGood || r?.kind === 'FIELD_GOAL') {
        // A kick aborted by a lethal hit is a fumble/turnover, not a miss: the
        // committed result decides whether the kick happened at all.
        if (!r.fieldGoalGood && r.fumble) {
          return ctx
            ? `${teamName(ctx.possession, ctx)} RECOVERS · NO KICK${flags}`
            : 'KICK ABORTED';
        }
        if (r.fieldGoalGood) {
          return ctx
            ? `FIELD GOAL BY ${teamName(r.scoringTeam ?? r.offense, ctx)}${score}${flags}`
            : 'FIELD GOAL IS GOOD!';
        }
        return ctx
          ? `FIELD GOAL NO GOOD · ${teamName(r.offense, ctx)} MISSES${flags}`
          : 'FIELD GOAL NO GOOD';
      }
      if (r?.kind === 'PUNT') {
        if (r.fumble) {
          return ctx
            ? `PUNT ABORTED · ${teamName(ctx.possession, ctx)} RECOVERS${flags}`
            : 'PUNT ABORTED';
        }
        return ctx
          ? `PUNT BY ${teamName(r.offense, ctx)}${r.touchback ? ' · TOUCHBACK' : ''}${flags}`
          : raw;
      }
      // A ref-killed routine play (a run, a sack, an incomplete pass) still
      // arrives as "REF LIQUIDATED! +4 YARDS · 5 Yards — Ref Bashing". Name the
      // side and keep the play words; the flag text is appended by the ref
      // branch (`flags`), which passes `appendFlags` — so don't repeat it.
      const killed = /^(REF LIQUIDATED|REF BASHING)!?\s/i.test(raw);
      if (killed) {
        const words = embeddedPlay(raw, ctx);
        return ctx && r ? `${teamName(r.offense, ctx)} · ${words}` : raw;
      }
      return raw;
    }
  }
}

/** The play list in play for the current down (4th down → special teams). */
export function catalogForDown(
  down: number,
): ReadonlyArray<{ id: string; label: string; kind: PlayKind }> {
  return down >= 4 ? FOURTH_DOWN_CATALOG : PLAY_CATALOG;
}

/**
 * The read/write surface `MatchController` operates on. `MatchScene` declares
 * every one of these fields (now non-private) and satisfies the interface
 * structurally; the controller owns no state, so this is a faithful port of the
 * former scene methods with `this.` replaced by `s` (the runtime surface).
 */
export interface MatchRuntime extends PreSnapRuntime {
  session: GameSession;
  live: LivePlay | null;
  liveResult: LivePlayResult | null;

  mode: 'PICK' | 'PRE_SNAP' | 'LIVE' | 'BANNER';
  selectedPlayIndex: number;
  /** CPU offense override: the away team's chosen offense play id this down (null
   *  while the human calls its own play). Overrides the A/B/C catalog in
   *  `prepareLivePlay`. Set the moment the CPU calls its play, so the CPU-huddle
   *  overlay can name it before the play is actually selected. */
  cpuPlayId: string | null;
  /** The nasty the coach armed alongside `cpuPlayId` (spent via `callNasty` at confirm). */
  cpuNasty: NastyKind | null;
  /** When the CPU finishes its huddle and selects the play (wall-clock reference),
   *  set at CPU pick time while the "CPU OFFENSE" overlay is showing. */
  cpuHuddleClock: number;
  /** When the CPU snaps (scene-elapsed wall-clock reference), set at CPU pick time. */
  cpuSnapClock: number;
  /** CPU pass beat counter: open windows at ~0.5 s, throw ~0.4 s later. */
  cpuPassClock: number;
  bannerText: string;
  bannerKind: BannerKind;
  bannerTimer: number;
  gameOver: boolean;
  /** Interactive extra-point choice pending after a human-scored touchdown.
   *  Null on CPU-scored TDs (auto kick) and once the choice has resolved. */
  patChoice?: PatChoice | null;
  highlightDefender: number;

  runDist: Map<string, number>;
  lastPos: Map<string, { x: number; y: number }>;
  animClock: Map<string, number>;
  animKind: Map<string, ActorAnimation>;
  presentation: Map<string, ActorPresentationState>;
  firstDownFieldX: number;

  hazardManager: HazardManager;
  nastyFields: NastyFieldEffects;
  nastySnap: ReturnType<NastyFieldEffects['tick']> | null;
  liveElapsed: number;
  gasCloud: { x: number; y: number; until: number } | null;
  pendingHazardHits: HazardHit[];
  liveLos: number;
  isPassPlay: boolean;
  isKickPlay: boolean;
  kickHoldMs: number;
  kickLocked: number | null;
  kickCommitted: boolean;
  passHoldMs: number;
  heldThrowKey: 'A' | 'B' | null;
  windowsOpen: boolean;
  windowOpenPressConsumed: boolean;
  hazardArmedForDemo: boolean;
  simAccumulator: number;
  lastFriction: number;
  lastSlow: number;

  ballFlight: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    t: number;
    dur: number;
    style: 'LOB' | 'BULLET';
    holdMs: number;
    onLand: () => void;
  } | null;
  passingUntil: number;

  damagePopups: { x: number; y: number; text: string; color: number; ttl: number }[];
  casualties: { id: string; x: number; y: number; ttl: number; label?: string }[];
  looseBall: { x: number; y: number; ttl: number } | null;
  ballHolderId: string | null;

  /** Hit-reaction camera offset state (pure math in `cameraRig`). */
  shake: CameraShake;
  /** Teams already warned about being one casualty from a forfeit (per match). */
  forfeitWarned: Set<string>;
  /** Last quarter whose end was announced, so each break is shown exactly once. */
  periodAnnounced?: number;

  /** Per-match controller assignment (L4); defaults to the 1P map in stubs. */
  controllers: ControllerMap;
  /** L6 bowl handoff; absent/null = exhibition match. */
  readonly bowl?: BowlHandoff | null;
  /** Mirrors `bowl !== null` for the pure HUD bridge. */
  readonly isBowl?: boolean;
  /** Team whose player owns pre-snap combos this down (the active human side). */
  routerTeam: TeamId;
  /** Last sampled input per team; the scene fills both slots each 60 Hz poll. */
  inputs?: Partial<Record<TeamId, InputSnapshot>>;
  /** The snapshot for a team's own keys/touch/gamepad slot. */
  activeInputFor(team: TeamId): InputSnapshot;
  playerInput: InputSnapshot;

  /** Input-level helpers retained on the scene; the controller reads them here.
   *  `team` defaults to the team with the ball; defense callers pass it explicitly. */
  buttonHeld(b: ArcadeButton, team?: TeamId): boolean;
  pressedBtn(b: ArcadeButton, team?: TeamId): boolean;
  releasedBtn(b: ArcadeButton, team?: TeamId): boolean;
  steerLeftEdge(team?: TeamId): boolean;
  steerRightEdge(team?: TeamId): boolean;
  /** Active CPU difficulty (defaults to 'normal' when omitted in unit-test stubs). */
  readonly difficulty?: MatchDifficulty;
  /** Start a fresh match from the terminal result screen. */
  restartMatch(): void;
}

/** Clear state that belongs to one match only when the result screen restarts
 *  in the *same* scene. `forfeitWarned` is a per-match set; without this a team
 *  warned in the previous game never hears the buzzer in the rematch. The
 *  impact shake is dropped too, so no stale hit carries into the new kickoff. */
export function resetMatchPresentation(s: MatchRuntime): void {
  s.forfeitWarned.clear();
  s.periodAnnounced = undefined;
  s.shake = { ...INITIAL_SHAKE };
}

/** The live-play mode state machine, operating on a `MatchRuntime`. */
export class MatchController {
  constructor(private readonly s: MatchRuntime) {}

  /** Faithful port of `MatchScene.confirmPlay`. */
  confirmPlay(index: number): void {
    this.s.selectedPlayIndex = index;
    this.s.cpuPlayId = null;
    this.s.cpuNasty = null;
    this.s.audiblePlayId = null;
    resetRouter(this.s);
    this.s.session.selectPlays(catalogForDown(this.s.session.down)[index]!.id, DEFAULT_DEFENSE);
    this.s.mode = 'PRE_SNAP';
    // Build the live play at pick time so the PRE_SNAP formation renders its
    // 14 actors in idle stances (both teams in home/away colours, ball at the
    // line of scrimmage). The down's sim clock does not start until `snap()`.
    this.prepareLivePlay();
  }

  /**
   * CPU offense call: ask the AI coach for the away team's play and feed it to
   * `selectPlays` (defense stays `DEFAULT_DEFENSE` for the human side). No human
   * A/B/C enters this path — the CPU plays itself. Called after the CPU-huddle
   * overlay has shown the play name for a readable beat.
   */
  private confirmCpuPlay(): void {
    if (this.s.gameOver) return;
    if (!this.s.cpuPlayId) return;
    const playId = this.s.cpuPlayId;
    this.s.session.selectPlays(playId, DEFAULT_DEFENSE);
    // The cheating coach spends the same once-per-half charge as the human, through
    // the same `callNasty` path, before the field effects are primed below.
    if (this.s.cpuNasty) cpuCallNasty(this.s, this.s.session.possession, this.s.cpuNasty);
    this.s.mode = 'PRE_SNAP';
    // Readable beat before the CPU snaps: ~0.8–1.2 s in PRE_SNAP.
    this.s.cpuSnapClock = performance.now() + 800 + (playId.length % 5) * 100;
    this.prepareLivePlay();
  }

  private updatePick(): void {
    if (this.s.gameOver) return;
    // CPU offense: the away team calls its own play without any human A/B/C. It
    // runs a two-phase huddle — first name the play in the "CPU OFFENSE" overlay
    // for a beat, then select it and move to PRE_SNAP.
    const possession = this.s.session.possession;
    const cpuOff = cpuOnOffense(this.s.session, this.s.controllers ?? CONTROLLERS_1P);
    if (cpuOff) {
      if (this.s.cpuPlayId === null) {
        const decision = cpuCallOffense(this.s.session, this.s.difficulty ?? 'normal');
        this.s.cpuPlayId = decision.offensePlayId;
        this.s.cpuNasty = decision.nasty;
        this.s.cpuHuddleClock = performance.now() + 800 + (decision.offensePlayId.length % 5) * 100;
        // Stay in PICK so the CPU-offense overlay renders before the snap beat.
      } else if (performance.now() >= this.s.cpuHuddleClock) {
        this.confirmCpuPlay();
      }
      return;
    }
    // Human offense (P1 in 1P, the team with the ball in 2P): clear stale CPU state.
    this.s.cpuPlayId = null;
    this.s.cpuNasty = null;
    const picker = activeTeamFor(this.s.controllers ?? CONTROLLERS_1P, possession);
    const catalog = catalogForDown(this.s.session.down);
    if (this.s.pressedBtn('A', picker)) this.s.selectedPlayIndex = 0;
    else if (this.s.pressedBtn('B', picker)) this.s.selectedPlayIndex = 1;
    else if (this.s.pressedBtn('C', picker)) this.s.selectedPlayIndex = 2;
    else if (this.s.steerLeftEdge(picker))
      this.s.selectedPlayIndex = (this.s.selectedPlayIndex + catalog.length - 1) % catalog.length;
    else if (this.s.steerRightEdge(picker))
      this.s.selectedPlayIndex = (this.s.selectedPlayIndex + 1) % catalog.length;
    else return;
    this.confirmPlay(this.s.selectedPlayIndex);
  }

  private updatePreSnap(dt: number): void {
    const controllers = this.s.controllers ?? CONTROLLERS_1P;
    const cpuOff = cpuOnOffense(this.s.session, controllers);
    // In 1P the home human still gets defensive combos while the CPU snaps; in
    // 2P the team with the ball owns every pre-snap combo with its own keys.
    this.s.routerTeam = activeTeamFor(controllers, this.s.session.possession);
    // The combo router runs on BOTH sides of the ball in 1P: on defense (CPU
    // possession) the human can still call A / A→C→A/B/C nasties, and the menu
    // timeout must tick while the CPU waits to snap. Calling it first also means
    // a bare C is consumed here as a non-snap on defense — the CPU owns that snap.
    const route = updateRouter(this.s, dt, () => this.prepareLivePlay());
    if (cpuOff) {
      // Hold the CPU's readable beat while a defensive menu is open, otherwise
      // the A→C→A/B/C combo the HUD advertises is unreachable in the ~1 s window.
      if (!menuOpen(this.s) && performance.now() >= this.s.cpuSnapClock) this.beginLivePlay();
      return;
    }
    // Human offense: a bare C from IDLE hikes; a C inside a menu never does.
    if (route === 'HIKE') this.beginLivePlay();
  }

  /** Build the 14-actor `LivePlay` and reset per-down presentation state. Safe to
   *  call again at snap time (idempotent: everything below is recomputed from the
   *  same unchanged session state, and the sim clock has not advanced yet). */
  prepareLivePlay(): void {
    // CPU offense: use the coach's chosen play id (bypassing the human A/B/C
    // catalog, which never contains punts/FGs/deep routes); otherwise the human
    // catalog index.
    const overrideId = this.s.cpuPlayId ?? this.s.audiblePlayId;
    const play = overrideId
      ? { id: overrideId, kind: getOffensePlay(overrideId).kind }
      : catalogForDown(this.s.session.down)[this.s.selectedPlayIndex]!;
    this.s.isPassPlay = play.kind === 'PASS';
    this.s.isKickPlay = play.kind === 'PUNT' || play.kind === 'FIELD_GOAL';
    // Capture the starting LOS for this down; every projection below uses it even
    // after `snap()` advances `session.los`, and the PRE_SNAP formation needs it.
    this.s.liveLos = this.s.session.los;
    // Prime the nasty audible field effects for this play (boost, grenades, gas,
    // hex, shroud); the sim already computed `session.effects` from valid actives.
    this.s.nastyFields = new NastyFieldEffects();
    this.s.nastyFields.begin(this.s.session.effects);
    const cpuPursuitMult = DIFFICULTY_TUNING[this.s.difficulty ?? 'normal'].cpuPursuitMult;
    const input = buildLivePlayInput(
      this.s.session,
      play.id,
      DEFAULT_DEFENSE,
      0x9e3779b9,
      cpuPursuitMult,
    );
    this.s.live = new LivePlay(input);
    // Initialize ball presentation ownership at formation time too: the opening
    // PRE_SNAP formation is rendered before `beginLivePlay()` runs, and anchoring
    // the ball to the live carrier here means a prior down's holder can't leak
    // into (or vanish from) this formation.
    this.s.ballHolderId = this.s.live.carrier.id;
    this.s.liveResult = null;
    this.s.highlightDefender = -1;
    this.s.simAccumulator = 0;
    this.s.runDist.clear();
    this.s.lastPos.clear();
    // Reset per-down presentation state *before* the formation's first render so
    // a pass play that ended in a tackle (windows still open) never leaks its
    // throwing-QB / receiver-badge state into the next formation's idle actors.
    this.s.animClock.clear();
    this.s.animKind.clear();
    this.s.presentation.clear();
    this.s.windowsOpen = false;
    this.s.windowOpenPressConsumed = false;
    this.s.ballFlight = null;
    this.s.damagePopups = [];
    this.s.casualties = [];
    this.s.looseBall = null;
    this.s.shake.amplitude = 0;
    this.s.shake.remaining = 0;
    // Reset the Ghoul Gas cloud with the other per-down presentation state: if the
    // previous down ended while gas was active, `liveElapsed` stays frozen through
    // the banner/PRE_SNAP, so a stale cloud would otherwise keep drawing over the
    // next formation until the snap (which resets it too).
    this.s.gasCloud = null;
    // Same for the throw-release window: a prior down's launch must not leave the
    // QB frozen in a wind-up while the next formation renders its idle stance.
    this.s.passingUntil = -1;
    // Capture the starting first-down target now; `snap()` mutates
    // `session.yardsToGo` when the result commits, which would otherwise drag the
    // amber line during the banner while the actors + LOS stay frozen. The
    // projector adds the 10-yard end-zone offset, so convert here as well.
    this.s.firstDownFieldX = this.s.liveLos + this.s.session.yardsToGo + 10;
  }

  beginLivePlay(): void {
    // The actor list is already built in `prepareLivePlay()` at pick time; only
    // the transient *runtime* state that accumulates during a live down is reset
    // here, then the sim clock starts.
    this.s.kickHoldMs = 0;
    this.s.kickLocked = null;
    this.s.kickCommitted = false;
    this.s.passHoldMs = 0;
    this.s.heldThrowKey = null;
    this.s.windowsOpen = false;
    this.s.windowOpenPressConsumed = false;
    this.s.cpuPassClock = 0;
    this.s.ballFlight = null;
    this.s.damagePopups = [];
    this.s.casualties = [];
    this.s.looseBall = null;
    // The center/QB holds the ball at the snap; presentation ownership reverts to
    // the live carrier until a pass launches it or a fumble knocks it loose.
    this.s.ballHolderId = this.s.live?.carrier.id ?? null;
    this.s.pendingHazardHits = [];
    this.s.liveElapsed = 0;
    this.s.nastySnap = null;
    this.s.gasCloud = null;
    this.s.passingUntil = -1;
    // Nasties are *selected* during PRE_SNAP (`session.callNasty`), after the pick
    // already primed the field effects at `prepareLivePlay()`. Reinitialize at snap
    // from the final pre-snap selection so a Dynamite Pitch arms its grenade count
    // and Hex/Shroud arm their timers instead of staying at their pick-time zeroes.
    this.s.nastyFields.begin(this.s.session.effects);
    // Entering the live down is part of building it: both the KeyC pre-snap path
    // and the e2e debug handle call `beginLivePlay()` directly, and both must land
    // in LIVE with a populated `this.s.live` (otherwise `updateLive` early-returns
    // forever and the whistle never fires).
    this.s.mode = 'LIVE';
    this.s.audio?.snap();
    if (
      this.s.live &&
      (this.s.controllers ?? CONTROLLERS_1P)[opponentOf(this.s.session.possession)] !== 'CPU'
    ) {
      assignDefaultDefender(this.s, this.s.live);
    }
  }

  /**
   * Launch a pass throw to receiver A/B/C. Re-exported from `matchSim` so the
   * scene's debug handle surface (`commitPassTo`) can keep reaching it.
   */
  commitPass(target: 'A' | 'B' | 'C'): void {
    commitPass(this.s, target);
  }

  /** Route the update loop's mode switch into the correct state-machine handler. */
  updateMode(dt: number): void {
    // A quarter that expired between plays (huddle/pre-snap clock) has no banner to
    // carry it forward: advance the period before any mode handler touches the session.
    if (settleExpiredPeriod(this.s)) return;
    tickNotice(this.s, dt);
    if (this.s.mode !== 'PRE_SNAP') resetRouter(this.s);
    switch (this.s.mode) {
      case 'PICK':
        this.updatePick();
        break;
      case 'PRE_SNAP':
        this.updatePreSnap(dt);
        break;
      case 'LIVE':
        updateLive(this.s, dt);
        break;
      case 'BANNER':
        updateBanner(this.s, dt);
        break;
    }
  }
}
