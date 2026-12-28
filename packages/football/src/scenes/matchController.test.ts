import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { ArcadeButton } from '@monster-league/shared-core';
import {
  MatchController,
  DEFAULT_DEFENSE,
  detailForKind,
  resetMatchPresentation,
  type MatchRuntime,
} from './matchController';
import { displayTeamName, updateBanner } from './matchOutcome';
import { bannerTitle, bannerKindForText } from '../ui/bannerCopy';
import { INITIAL_SHAKE, kickShake } from './cameraRig';
import { GameSession } from '../sim/GameSession';
import { getOffensePlay } from '../sim/Playbook';
import { cpuOnOffense } from './cpuOpponent';
import { CONTROLLERS_1P, controllersFor, type ControllerMap } from './playerControl';
import type { Faction, TeamId } from '../sim/index';
import { NastyFieldEffects } from '../field/NastyFieldEffects';

/**
 * Regression guard for the CPU-opponent state machine (PR #18 review finding):
 * `s.cpuPlayId` must be cleared when a down ends, or the away team re-runs its
 * FIRST call for the whole drive, skipping the huddle beat and replaying a
 * RUN/PASS on 4th down instead of PUNT/FIELD_GOAL.
 *
 * These tests drive the real `MatchController.updateMode` PICK→PRE_SNAP cycle
 * across two consecutive CPU downs using a hand-rolled `MatchRuntime` over a
 * real `GameSession`, and assert the coach is asked fresh each down.
 */

/** A `MatchRuntime` narrowed to the fields the PICK/PRE_SNAP/`updateBanner` path
 *  touches. The live-sim surface is stubbed because these tests never enter LIVE. */
function makeRuntime(session: GameSession): MatchRuntime {
  return {
    session,
    live: null,
    liveResult: null,
    mode: 'PICK',
    selectedPlayIndex: 0,
    cpuPlayId: null,
    cpuNasty: null,
    cpuHuddleClock: 0,
    cpuSnapClock: 0,
    cpuPassClock: 0,
    bannerText: '',
    bannerKind: 'NEUTRAL',
    bannerTimer: 0,
    audible: null,
    audibleClock: 0,
    audibleCombo: [],
    audiblePlayId: null,
    nastyNotice: '',
    nastyNoticeKind: null,
    nastyNoticeTimer: 0,
    gameOver: false,
    highlightDefender: -1,
    runDist: new Map(),
    lastPos: new Map(),
    animClock: new Map(),
    animKind: new Map(),
    presentation: new Map(),
    firstDownFieldX: 0,
    hazardManager: undefined as unknown as MatchRuntime['hazardManager'],
    nastyFields: undefined as unknown as MatchRuntime['nastyFields'],
    nastySnap: null,
    liveElapsed: 0,
    gasCloud: null,
    pendingHazardHits: [],
    liveLos: session.los,
    isPassPlay: false,
    isKickPlay: false,
    kickHoldMs: 0,
    kickLocked: null,
    kickCommitted: false,
    passHoldMs: 0,
    heldThrowKey: null,
    windowsOpen: false,
    windowOpenPressConsumed: false,
    hazardArmedForDemo: true,
    simAccumulator: 0,
    lastFriction: 1,
    lastSlow: 1,
    ballFlight: null,
    passingUntil: -1,
    damagePopups: [],
    casualties: [],
    looseBall: null,
    ballHolderId: null,
    shake: { amplitude: 0, remaining: 0, duration: 0, phase: 0 },
    forfeitWarned: new Set<string>(),
    controllers: CONTROLLERS_1P,
    routerTeam: 'home',
    activeInputFor: () => ({
      x: 0,
      y: 0,
      buttons: { A: false, B: false, C: false, START: false },
      pressed: { A: false, B: false, C: false, START: false },
    }),
    playerInput: {
      x: 0,
      y: 0,
      buttons: { A: false, B: false, C: false, START: false },
      pressed: { A: false, B: false, C: false, START: false },
    },
    buttonHeld: () => false,
    pressedBtn: () => false,
    releasedBtn: () => false,
    steerLeftEdge: () => false,
    steerRightEdge: () => false,
    restartMatch: () => {},
  };
}

/** An away-possession session placed mid-drive (already past coin toss/kickoff). */
function awaySession(over: { down?: number; los?: number; yardsToGo?: number } = {}): GameSession {
  const g = new GameSession({ seed: 7 });
  g.possession = 'away';
  g.phase = 'HUDDLE_PLAYCALL';
  g.down = over.down ?? 1;
  g.los = over.los ?? 30;
  g.yardsToGo = over.yardsToGo ?? 10;
  return g;
}

describe('MatchController CPU offense cycle', () => {
  let now = 0;
  let nowSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    now = 0;
    nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    nowSpy.mockRestore();
  });

  it('clears the CPU call when a down ends (the review bug)', () => {
    const s = makeRuntime(awaySession());
    // A stale CPU call left over from the previous down, with the banner about
    // to dismiss into the next huddle — the exact state the bug left behind.
    s.cpuPlayId = 'INSIDE_GORE_RUN';
    s.cpuHuddleClock = 999; // in the past → would be re-confirmed if not cleared
    s.cpuSnapClock = 123;
    s.cpuPassClock = 456;
    s.mode = 'BANNER';
    s.bannerTimer = 0; // already elapsed
    s.session.phase = 'PLAY_OVER_BANNER'; // the just-committed down's banner

    updateBanner(s, 0.1);

    expect(s.mode).toBe('PICK');
    expect(s.cpuPlayId).toBeNull();
    expect(s.cpuHuddleClock).toBe(0);
    expect(s.cpuSnapClock).toBe(0);
    expect(s.cpuPassClock).toBe(0);
  });

  it('re-runs the coach fresh on each consecutive CPU down', () => {
    const s = makeRuntime(awaySession());
    const c = new MatchController(s);

    // Down 1: PICK beat arms the call, then the huddle clock elapses → PRE_SNAP.
    c.updateMode(0);
    expect(s.mode).toBe('PICK');
    expect(s.cpuPlayId).not.toBeNull();
    expect(s.cpuHuddleClock).toBeGreaterThan(now);

    now = s.cpuHuddleClock + 1;
    c.updateMode(0);
    expect(s.mode).toBe('PRE_SNAP');
    expect(s.session.phase).toBe('PRE_SNAP');

    // Down 1 ends: back to the huddle after the banner dismisses.
    s.mode = 'BANNER';
    s.bannerTimer = 0;
    s.session.phase = 'PLAY_OVER_BANNER';
    updateBanner(s, 0.1);
    expect(s.mode).toBe('PICK');
    expect(s.session.phase).toBe('HUDDLE_PLAYCALL');
    expect(s.cpuPlayId).toBeNull();

    // Down 2: a NEW call is armed, not the stale first call re-confirmed.
    c.updateMode(0);
    expect(cpuOnOffense(s.session)).toBe(true);
    expect(s.cpuPlayId).not.toBeNull();
    // The huddle beat is re-armed in the future (not instantly confirmed).
    expect(s.cpuHuddleClock).toBeGreaterThan(now);
    // The coach was asked again (fresh `cpuPlayId`), with the CPU still in PICK
    // naming the play before select.
    expect(s.mode).toBe('PICK');
  });

  it('picks PUNT on 4th down instead of re-running a stale 1st-down run', () => {
    const s = makeRuntime(awaySession({ down: 4, los: 20, yardsToGo: 5 }));
    const c = new MatchController(s);

    // A stale 1st-down run call with the huddle clock already elapsed. The
    // previous down's banner dismisses (the fix clears the stale call), then the
    // next PICK re-runs the coach, which on 4th & 5 at the 20 returns PUNT.
    s.cpuPlayId = 'INSIDE_GORE_RUN';
    s.cpuHuddleClock = 0;
    s.mode = 'BANNER';
    s.bannerTimer = 0;
    s.session.phase = 'PLAY_OVER_BANNER';
    updateBanner(s, 0.1); // down ends → clears cpuPlayId, mode → PICK
    expect(s.mode).toBe('PICK');
    expect(s.cpuPlayId).toBeNull();

    c.updateMode(0);
    // Re-run of the coach arms a fresh 4th-down call (not the stale run).
    expect(s.cpuPlayId).not.toBe('INSIDE_GORE_RUN');
    expect(getOffensePlay(s.cpuPlayId!).kind).toBe('PUNT');

    // Elapse the huddle beat → the CPU selects the punt and enters PRE_SNAP.
    now = s.cpuHuddleClock + 1;
    c.updateMode(0);
    expect(s.mode).toBe('PRE_SNAP');
    expect(s.session.phase).toBe('PRE_SNAP');
    expect(s.isKickPlay).toBe(true);
  });

  it('the cheating CPU arms the coach nasty through callNasty and never exceeds its charges', () => {
    const s = makeRuntime(awaySession());
    s.nastyFields = new NastyFieldEffects();
    const c = new MatchController(s);

    // Down 1: the coach's nasty is armed at call time and spent at select time.
    s.cpuPlayId = 'QUICK_SLANTS';
    s.cpuNasty = 'BAT_WING_JET_BOOST';
    s.cpuHuddleClock = 0;
    c.updateMode(0);
    expect(s.mode).toBe('PRE_SNAP');
    expect(s.session.nastyLog).toEqual([{ team: 'away', kind: 'BAT_WING_JET_BOOST', half: 1 }]);
    expect(s.session.charges.available('away', 'BAT_WING_JET_BOOST', 1)).toBe(false);
    expect(s.nastyNotice).toContain('CPU NASTY');
    expect(s.session.effects.active).toContain('BAT_WING_JET_BOOST');

    // Down 2 in the same half: the same trick is refused — no extra charges.
    s.session.phase = 'HUDDLE_PLAYCALL';
    s.cpuPlayId = 'QUICK_SLANTS';
    s.cpuNasty = 'BAT_WING_JET_BOOST';
    s.cpuHuddleClock = 0;
    c.updateMode(0);
    expect(s.session.nastyLog).toHaveLength(1);
  });

  it('advances the period when the between-plays clock expires in the huddle (QA freeze)', () => {
    // QA gate defect: tickPlayClock ends the quarter with no banner to carry it, so the
    // session sat in QUARTER_END and the scene kept running a dead down forever.
    const g = awaySession();
    g.clockRunning = true;
    g.clock = 1;
    const s = makeRuntime(g);
    const c = new MatchController(s);

    g.tickPlayClock(2);
    expect(g.phase).toBe('QUARTER_END');

    // The break is announced first, then the same wind-down carries the match on.
    c.updateMode(0);
    expect(s.mode).toBe('BANNER');
    expect(s.bannerKind).toBe('QUARTER_END');
    expect(s.bannerText).toMatch(/^END OF Q1 · .*0 — 0/);
    c.updateMode(1);
    expect(g.quarter).toBe(1); // still being read
    c.updateMode(s.bannerTimer);
    expect(g.quarter).toBe(2);
    expect(g.phase).toBe('HUDDLE_PLAYCALL');
    expect(s.mode).toBe('PICK');
    expect(s.gameOver).toBe(false);
  });

  it('winds through halftime (kickoff included) when the clock expires in Q2', () => {
    const g = awaySession();
    g.quarter = 2;
    g.clockRunning = true;
    g.clock = 1;
    const s = makeRuntime(g);
    g.tickPlayClock(2);
    expect(g.phase).toBe('HALFTIME');

    const c = new MatchController(s);
    c.updateMode(0);
    expect(s.mode).toBe('BANNER');
    expect(s.bannerKind).toBe('HALFTIME');
    // The player is told the score and who has the ball next, by the franchise
    // name they know — "Fester Valley Stiffs", never the retired name.
    const receiver = s.session.roster[g.secondHalfReceiver].faction;
    const receiverName = displayTeamName(receiver);
    expect(s.bannerText).toMatch(/^HALF TIME · .*0 — 0/);
    expect(s.bannerText).toContain('BONEYARD REAPERS 0 — 0 FESTER VALLEY STIFFS');
    expect(s.bannerText).toContain(`${receiverName} get the ball`);
    expect(s.bannerText).not.toMatch(/deadskin/i);
    c.updateMode(s.bannerTimer);
    expect(g.quarter).toBe(3);
    expect(g.phase).toBe('HUDDLE_PLAYCALL');
    expect(g.possession).toBe(g.secondHalfReceiver);
    expect(s.mode).toBe('PICK');
  });

  it('announces the same quarter again after a restart', () => {
    const g = awaySession();
    const s = makeRuntime(g);
    s.periodAnnounced = 1;
    resetMatchPresentation(s);
    g.clockRunning = true;
    g.clock = 1;
    g.tickPlayClock(2);
    new MatchController(s).updateMode(0);
    expect(s.bannerKind).toBe('QUARTER_END');
  });

  it('shows the result card when the final clock expires between plays', () => {
    const g = awaySession();
    g.quarter = 4;
    g.clockRunning = true;
    g.clock = 1;
    const s = makeRuntime(g);
    g.tickPlayClock(2);
    expect(g.phase).toBe('GAME_OVER');

    new MatchController(s).updateMode(0);
    expect(s.gameOver).toBe(true);
    expect(s.mode).toBe('BANNER');
    // Idempotent: a second frame must not re-run the wind-down.
    s.bannerTimer = 5;
    new MatchController(s).updateMode(0.1);
    expect(s.bannerTimer).toBeLessThan(5);
  });

  it('the human A/B/C never calls the CPU play (CPU path ignores pressed buttons)', () => {
    const s = makeRuntime(awaySession());
    const c = new MatchController(s);
    // Jam every human button: on a CPU down the pick path reads none of them.
    const pressed = vi.spyOn(s, 'pressedBtn');
    c.updateMode(0);
    // Still armed the coach's call (PICK, not a human-catalog pick). The CPU
    // plays its own id; A/B/C are never consulted, so pressedBtn is not called.
    expect(s.mode).toBe('PICK');
    expect(s.cpuPlayId).not.toBeNull();
    expect(pressed).not.toHaveBeenCalled();

    const called = s.cpuPlayId!;
    now = s.cpuHuddleClock + 1;
    c.updateMode(0);
    expect(s.session.phase).toBe('PRE_SNAP');
    expect(s.cpuPlayId).toBe(called);
    expect(getOffensePlay(called).kind).toBe('PASS'); // 1st & 10 open field
    expect(DEFAULT_DEFENSE).toBe('BONE_CRUSH_BASE');
  });

  it('routes real defensive A→C→A nasties through the controller and never lets C snap for the CPU', () => {
    const s = makeRuntime(awaySession());
    const pressed = new Set<ArcadeButton>();
    s.pressedBtn = (b) => pressed.has(b);
    const c = new MatchController(s);
    const press = (b: ArcadeButton): void => {
      pressed.add(b);
      c.updateMode(0.016); // one edge per frame, like the InputManager
      pressed.delete(b);
    };

    // PICK → PRE_SNAP on the CPU huddle beat (selectPlays arms the defense play).
    c.updateMode(0);
    now = s.cpuHuddleClock + 1;
    c.updateMode(0);
    expect(s.mode).toBe('PRE_SNAP');
    expect(cpuOnOffense(s.session)).toBe(true);
    expect(s.session.selectedDefensePlayId).toBe(DEFAULT_DEFENSE);

    // With the CPU's own snap still in the future, a bare C does NOT snap and
    // does not open a menu — the router consumed it as a non-hike on defense.
    s.cpuSnapClock = now + 5000;
    press('C');
    expect(s.mode).toBe('PRE_SNAP');
    expect(s.audible).toBeNull();
    expect(s.session.effects.active).toEqual([]);

    // A→C→A calls QB Crypt Blitz even though the CPU snap clock has already
    // elapsed: the open menu holds the snap so the combo is actually reachable.
    s.cpuSnapClock = 0;
    press('A');
    expect(s.mode).toBe('PRE_SNAP');
    expect(s.audible?.state).toBe('AUDIBLE_MENU');
    press('C');
    expect(s.mode).toBe('PRE_SNAP');
    expect(s.audible?.state).toBe('NASTY_MENU');
    // Give the CPU a future beat for the resolving press so the callout can be
    // inspected in PRE_SNAP; the snap itself is proven on the next frame below.
    s.cpuSnapClock = now + 5000;
    press('A');
    expect(s.session.effects.active).toContain('QB_CRYPT_BLITZ');
    expect(s.nastyNoticeKind).toBe('call');
    expect(s.nastyNotice).toContain('QB CRYPT BLITZ');
    expect(s.audible).toBeNull();
    expect(s.mode).toBe('PRE_SNAP');

    // Once the combo resolves, the CPU's elapsed beat snaps on the next frame.
    s.cpuSnapClock = 0;
    c.updateMode(0.016);
    expect(s.mode).toBe('LIVE');
  });
});

describe('per-match presentation reset', () => {
  it('clears the forfeit-warning memory and pending shake for a rematch', () => {
    const s = makeRuntime(new GameSession({ seed: 7 }));
    s.forfeitWarned.add('home');
    kickShake(s.shake, 'CASUALTY');
    expect(s.shake.amplitude).toBeGreaterThan(0);

    resetMatchPresentation(s);

    expect(s.forfeitWarned.size).toBe(0);
    expect(s.shake).toEqual({ ...INITIAL_SHAKE });
  });
});

describe('CPU difficulty wiring in MatchController', () => {
  it('arms a nasty on 1st & 10 in nasty difficulty and suppresses it in easy', () => {
    const easyRuntime: MatchRuntime = { ...makeRuntime(awaySession()), difficulty: 'easy' };
    new MatchController(easyRuntime).updateMode(0.016);
    expect(easyRuntime.cpuPlayId).not.toBeNull();
    expect(easyRuntime.cpuNasty).toBeNull();

    const nastyRuntime: MatchRuntime = { ...makeRuntime(awaySession()), difficulty: 'nasty' };
    new MatchController(nastyRuntime).updateMode(0.016);
    expect(nastyRuntime.cpuPlayId).not.toBeNull();
    expect(nastyRuntime.cpuNasty).not.toBeNull();
  });
});

describe('2P hot-seat pre-snap routing', () => {
  it('lets P2 pick and snap on away possession while P1 keys are ignored', () => {
    const s = makeRuntime(awaySession());
    s.controllers = controllersFor(2);
    s.nastyFields = new NastyFieldEffects();
    let pickerTeam: TeamId = 'home';
    s.pressedBtn = (b, team) => b === 'A' && (team ?? 'home') === pickerTeam;
    const c = new MatchController(s);

    // P1's A is ignored while the away team has the ball: no play, no CPU call.
    c.updateMode(0);
    expect(s.mode).toBe('PICK');
    expect(s.cpuPlayId).toBeNull();

    // P2's A picks the away play with the same catalog path as 1P.
    pickerTeam = 'away';
    c.updateMode(0);
    expect(s.mode).toBe('PRE_SNAP');
    expect(s.session.selectedOffensePlayId).not.toBeNull();
    expect(s.cpuPlayId).toBeNull();

    // The router asks the away player for A/B/C, never P1; a bare C from P2 hikes.
    const queried: TeamId[] = [];
    s.pressedBtn = (b, team) => {
      if (b === 'C') queried.push((team ?? 'home') as TeamId);
      return b === 'C' && (team ?? 'home') === 'away';
    };
    c.updateMode(0.016);
    expect(s.mode).toBe('LIVE');
    expect(queried).toContain('away');
    expect(queried).not.toContain('home');
    expect(s.cpuPlayId).toBeNull();
  });
});

describe('GAME_OVER restart keys (PR #38 review fix)', () => {
  afterEach(() => vi.restoreAllMocks());

  function finalRuntime(controllers: ControllerMap) {
    const s = makeRuntime(new GameSession({ seed: 7 }));
    s.controllers = controllers;
    s.gameOver = true;
    s.bannerTimer = 0;
    return s;
  }

  it('lets P2 restart with the advertised Enter/C keys on the 2P final card', () => {
    const s = finalRuntime(controllersFor(2));
    s.pressedBtn = (b, team) => (team ?? 'home') === 'away' && (b === 'START' || b === 'C');
    const restart = vi.spyOn(s, 'restartMatch');
    updateBanner(s, 0.1);
    expect(restart).toHaveBeenCalledOnce();
  });

  it('still lets P1 restart with its own keys on the 2P final card', () => {
    const s = finalRuntime(controllersFor(2));
    s.pressedBtn = (b, team) => (team ?? 'home') === 'home' && (b === 'START' || b === 'C');
    const restart = vi.spyOn(s, 'restartMatch');
    updateBanner(s, 0.1);
    expect(restart).toHaveBeenCalledOnce();
  });

  it('never lets the CPU team restart on the 1P final card', () => {
    const s = finalRuntime(CONTROLLERS_1P);
    s.pressedBtn = (_b, team) => (team ?? 'home') === 'away';
    const restart = vi.spyOn(s, 'restartMatch');
    updateBanner(s, 0.1);
    expect(restart).not.toHaveBeenCalled();
  });

  it('changes teams when P2 presses B alone on the 2P final card', () => {
    const s = finalRuntime(controllersFor(2));
    s.pressedBtn = (b, team) => b === 'B' && (team ?? 'home') === 'away';
    const restart = vi.spyOn(s, 'restartMatch');
    // changeTeams clears the setup-skip marker before navigating; jsdom makes
    // window.location.assign non-configurable and localStorage is a Proxy, so
    // assert removal via Storage.prototype.
    const cleared = vi.spyOn(Storage.prototype, 'removeItem');

    updateBanner(s, 0.1);

    expect(restart).not.toHaveBeenCalled();
    expect(cleared).toHaveBeenCalledWith('mla.football.skipSetup');
  });

  it('changes teams when P1 presses B alone on the 1P final card', () => {
    const s = finalRuntime(CONTROLLERS_1P);
    s.pressedBtn = (b, team) => b === 'B' && (team ?? 'home') === 'home';
    const restart = vi.spyOn(s, 'restartMatch');
    const cleared = vi.spyOn(Storage.prototype, 'removeItem');

    updateBanner(s, 0.1);

    expect(restart).not.toHaveBeenCalled();
    expect(cleared).toHaveBeenCalledWith('mla.football.skipSetup');
  });

  it('prioritizes B over the restart keys when both are pressed on the same tick', () => {
    const s = finalRuntime(controllersFor(2));
    s.pressedBtn = (b, team) => (team ?? 'home') === 'away' && (b === 'B' || b === 'START');
    const restart = vi.spyOn(s, 'restartMatch');
    const cleared = vi.spyOn(Storage.prototype, 'removeItem');

    updateBanner(s, 0.1);

    expect(cleared).toHaveBeenCalledWith('mla.football.skipSetup');
    expect(restart).not.toHaveBeenCalled();
  });

  it('never lets the CPU team change teams on the 1P final card', () => {
    const s = finalRuntime(CONTROLLERS_1P);
    s.pressedBtn = (_b, team) => (team ?? 'home') === 'away';
    const restart = vi.spyOn(s, 'restartMatch');
    const cleared = vi.spyOn(Storage.prototype, 'removeItem');

    updateBanner(s, 0.1);

    expect(cleared).not.toHaveBeenCalled();
    expect(restart).not.toHaveBeenCalled();
  });
});

describe('interactive PAT choice', () => {
  function patRuntime(controllers: ControllerMap = CONTROLLERS_1P): MatchRuntime {
    const session = new GameSession({ seed: 1993 });
    session.coinToss('home');
    session.possession = 'home';
    session.phase = 'EXTRA_POINT';
    const s = makeRuntime(session);
    s.mode = 'BANNER';
    s.bannerTimer = 0;
    s.controllers = controllers;
    s.patChoice = null;
    return s;
  }

  beforeEach(() => {
    const host = document.createElement('div');
    host.id = 'banner';
    document.body.append(host);
  });
  afterEach(() => {
    document.getElementById('banner')?.remove();
  });

  it('offers A/B to the human scorer instead of auto-kicking', () => {
    const s = patRuntime();
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    expect(s.patChoice?.team).toBe('home');
    expect(s.patChoice?.remaining).toBeGreaterThan(0);
    expect(document.querySelector('[data-testid="pat-overlay"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="pat-countdown"]')?.textContent).toContain('5');
    expect(kick).not.toHaveBeenCalled();

    s.pressedBtn = (b, team) => b === 'A' && (team ?? 'home') === 'home';
    updateBanner(s, 0.016);
    expect(kick).toHaveBeenCalledWith('KICK');
    expect(s.patChoice).toBeNull();
    expect(document.querySelector('[data-testid="pat-overlay"]')).toBeNull();
    expect(s.bannerText).toMatch(/EXTRA POINT GOOD|PAT FAILED/);
  });

  it('B calls a two-point conversion', () => {
    const s = patRuntime();
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    s.pressedBtn = (b, team) => b === 'B' && (team ?? 'home') === 'home';
    updateBanner(s, 0.016);
    expect(kick).toHaveBeenCalledWith('CONVERSION');
    expect(s.bannerText).toMatch(/2-PT CONVERSION/);
  });

  it('auto-kicks for a CPU-scored touchdown with no overlay', () => {
    const s = patRuntime({ home: 'CPU', away: 'P2' });
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    expect(kick).toHaveBeenCalledWith('KICK');
    expect(s.patChoice).toBeNull();
    expect(document.querySelector('[data-testid="pat-overlay"]')).toBeNull();
  });

  it('auto-kicks for a CPU away-team touchdown in 1P/Monster Bowl without showing an overlay', () => {
    const s = patRuntime(CONTROLLERS_1P);
    s.session.possession = 'away';
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    expect(kick).toHaveBeenCalledWith('KICK');
    expect(s.patChoice).toBeNull();
    expect(document.querySelector('[data-testid="pat-overlay"]')).toBeNull();
  });

  it('routes away-team PAT keyboard input only to P2 in 2P hot-seat', () => {
    const s = patRuntime(controllersFor(2));
    s.session.possession = 'away';
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    expect(s.patChoice?.team).toBe('away');

    // P1 keys must be ignored while P2 owns the away PAT choice.
    s.pressedBtn = (b, team) => (b === 'A' || b === 'B') && (team ?? 'home') === 'home';
    updateBanner(s, 0.016);
    expect(kick).not.toHaveBeenCalled();
    expect(s.patChoice?.team).toBe('away');

    // P2 A selects KICK; the away score delta matches the banner result.
    s.pressedBtn = (b, team) => b === 'A' && (team ?? 'home') === 'away';
    updateBanner(s, 0.016);
    expect(kick).toHaveBeenCalledWith('KICK');
    expect(s.patChoice).toBeNull();
    expect(s.bannerText).toMatch(/EXTRA POINT GOOD|PAT FAILED/);
  });

  it('defaults to a kick when the 5-second countdown expires', () => {
    const s = patRuntime();
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    updateBanner(s, 6);
    expect(kick).toHaveBeenCalledWith('KICK');
    expect(s.patChoice).toBeNull();
  });

  it('uses P2 keycaps and button codes when the away team scores in 2P', () => {
    const s = patRuntime(controllersFor(2));
    s.session.possession = 'away';
    updateBanner(s, 0.016);
    expect(s.patChoice?.team).toBe('away');
    const cards = document.querySelectorAll('[data-testid="pat-kick"], [data-testid="pat-two"]');
    expect(cards).toHaveLength(2);
    expect(document.querySelector('[data-testid="pat-kick"]')?.textContent).toContain('[Z]');
    expect(document.querySelector('[data-testid="pat-two"]')?.textContent).toContain('[X]');
    expect(document.querySelector('[data-testid="pat-hint"]')?.textContent).toContain('[Z] / [X]');
    expect(document.querySelector('[data-testid="pat-overlay"]')?.getAttribute('role')).toBe(
      'group',
    );
    cards.forEach((card) => {
      expect((card as HTMLElement).tabIndex).toBe(-1);
      expect(card.getAttribute('aria-label')).toMatch(/KICK PAT|GO FOR 2/);
    });
  });

  it('pointer clicks commit a kick exactly once without synthetic key edges', () => {
    const s = patRuntime();
    const kick = vi.spyOn(s.session, 'extraPoint');
    const keys: KeyboardEvent[] = [];
    const onKey = (e: Event): void => {
      keys.push(e as KeyboardEvent);
    };
    window.addEventListener('keydown', onKey);
    updateBanner(s, 0.016);
    const card = document.querySelector<HTMLButtonElement>('[data-testid="pat-kick"]')!;
    // A real touch tap fires `click` on the card; a pointer/click pair is also
    // harmless because resolvePatChoice is one-shot.
    card.click();
    card.click();
    window.removeEventListener('keydown', onKey);
    expect(kick).toHaveBeenCalledTimes(1);
    expect(kick).toHaveBeenCalledWith('KICK');
    expect(keys).toEqual([]);
    expect(s.patChoice).toBeNull();
    expect(document.getElementById('pat-choice')).toBeNull();
    expect(s.bannerText).toMatch(/EXTRA POINT GOOD|PAT FAILED/);
  });

  it('P2 away-team pointer click commits a conversion', () => {
    const s = patRuntime(controllersFor(2));
    s.session.possession = 'away';
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    const before = s.session.score.away;
    document.querySelector<HTMLButtonElement>('[data-testid="pat-two"]')!.click();
    expect(kick).toHaveBeenCalledWith('CONVERSION');
    expect(s.session.score.away).toBeGreaterThanOrEqual(before);
    expect(s.patChoice).toBeNull();
    expect(document.getElementById('pat-choice')).toBeNull();
    expect(s.bannerText).toContain('2-PT CONVERSION');
  });

  it('blurs a focused pointer card before the result banner swaps the DOM', () => {
    const s = patRuntime();
    const kick = vi.spyOn(s.session, 'extraPoint');
    updateBanner(s, 0.016);
    const card = document.querySelector<HTMLButtonElement>('[data-testid="pat-kick"]')!;
    // Browsers only focus buttons on pointerdown for focusable buttons (ours is
    // tabIndex=-1), but a programmatic focus must not survive the DOM swap:
    // otherwise its next key event is swallowed by InputManager's target guard.
    card.focus();
    expect(document.activeElement).toBe(card);
    s.pressedBtn = (b, team) => b === 'B' && (team ?? 'home') === 'home';
    updateBanner(s, 0.016);
    expect(kick).toHaveBeenCalledWith('CONVERSION');
    expect(document.activeElement).not.toBe(card);
  });
});

describe('extra-point result on the last snap of a period', () => {
  /**
   * A touchdown scored on the snap that expires the quarter leaves the session in
   * EXTRA_POINT with `clockExpired` set: the extra point then ends the period
   * (QUARTER_END / HALFTIME in Q1-3, GAME_OVER in Q4). The result banner must be
   * readable for its full countdown before the break banner or final card replaces
   * it — previously the period settlement ran on the very next frame.
   */
  function lastSnapTdRuntime(quarter: number): MatchRuntime {
    const session = new GameSession({ seed: 1993 });
    session.coinToss('home');
    session.possession = 'home';
    session.quarter = quarter;
    session.phase = 'HUDDLE_PLAYCALL';
    session.los = 95;
    session.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    // The snap's own runoff drains the clock to zero: the TD is the last play.
    session.clock = 0.5;
    session.clockRunning = true;
    session.snap({ force: { yards: 5, fumble: false, tackleDamage: 1 } });
    expect(session.phase).toBe('PLAY_OVER_BANNER');
    const s = makeRuntime(session);
    // Stand in for the touchdown banner sitting on screen with its countdown
    // spent: `updateBanner` reads these three fields, and the wind-down below
    // re-renders through `showBanner`. (`showBanner` owns bannerKind from the
    // text, so this setup does not set it.)
    s.mode = 'BANNER';
    s.bannerText = session.lastResult!.banner;
    s.bannerTimer = 0;
    return s;
  }

  for (const [quarter, button] of [1, 2, 3, 4].flatMap((q) => [
    [q, 'A'] as const,
    [q, 'B'] as const,
  ])) {
    it(`keeps the ${button === 'A' ? 'kick' : 'conversion'} result readable through Q${quarter}`, () => {
      const s = lastSnapTdRuntime(quarter);
      const c = new MatchController(s);
      // Dismiss the touchdown banner, then choose: the result banner starts.
      c.updateMode(0.016);
      expect(s.session.phase).toBe('EXTRA_POINT');
      expect(s.patChoice).not.toBeNull();
      const kick = vi.spyOn(s.session, 'extraPoint');
      s.pressedBtn = (b, team) => b === button && (team ?? 'home') === 'home';
      c.updateMode(0.016);
      expect(kick).toHaveBeenCalledWith(button === 'A' ? 'KICK' : 'CONVERSION');
      const result = s.bannerText;
      expect(result).toMatch(/EXTRA POINT GOOD|PAT FAILED|2-PT CONVERSION/);

      // The quarter is over, but the result banner owns the frame while it counts down.
      c.updateMode(0.016);
      expect(s.bannerText).toBe(result);
      expect(s.gameOver).toBe(false);
      c.updateMode(1.0);
      expect(s.bannerText).toBe(result);

      // Once the countdown ends the break (Q1-3) or the final card (Q4) appears.
      c.updateMode(2.0);
      if (quarter < 4) {
        expect(s.bannerKind).toBe(quarter === 2 ? 'HALFTIME' : 'QUARTER_END');
        expect(s.session.quarter).toBe(quarter);
        // The break is then read for its own full countdown, not one frame...
        const breakText = s.bannerText;
        c.updateMode(0.016);
        c.updateMode(1.0);
        expect(s.bannerText).toBe(breakText);
        expect(s.session.quarter).toBe(quarter);
        // ...and advances to the next period as before.
        c.updateMode(s.bannerTimer);
        expect(s.session.quarter).toBe(quarter + 1);
        expect(s.session.phase).toBe('HUDDLE_PLAYCALL');
      } else {
        expect(s.gameOver).toBe(true);
        expect(
          document.getElementById('banner')?.querySelector('[data-testid="result-card"]'),
        ).not.toBeNull();
      }
    });
  }
});

describe('banner detail adds to its headline', () => {
  // Resolved from the faction registry the same way the banner resolves them,
  // so a franchise rename never desynchronises this expectation from the copy.
  const teamName = (faction: Faction) => displayTeamName(faction).toUpperCase();
  const HOME = teamName('REAPERS' as Faction);
  const AWAY = teamName('DEADSKINS' as Faction);

  /** Real committed snap: coin toss + touchback kickoff, then a selected play. */
  function committed(offense: 'home' | 'away', play = 'INSIDE_GORE_RUN') {
    const session = new GameSession({ seed: 7 });
    session.coinToss(offense);
    session.kickoff({ touchback: true });
    session.selectPlays(play, 'BONE_CRUSH_BASE');
    return session;
  }

  it('names the scoring team and the new score after a real touchdown', () => {
    const session = committed('home');
    const result = session.snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(result.touchdown).toBe(true);
    expect(result.scoringTeam).toBe('home');

    const headline = bannerTitle('TOUCHDOWN');
    const detail = detailForKind('TOUCHDOWN', result.banner, session);
    expect(detail).not.toBe(headline);
    expect(detail).not.toContain('TOUCHDOWN');
    expect(detail).toContain(HOME);
    expect(detail).toContain(`${session.score.home}-${session.score.away}`);
  });

  it('does not blame the throwing team for a real interception', () => {
    const session = committed('away', 'QUICK_SLANTS');
    const before = session.possession;
    const result = session.snap({
      force: { complete: false, sacked: false, intercepted: true, yards: 6 },
    });
    expect(before).toBe('away');
    expect(session.possession).toBe('home'); // the team that made the pick
    const detail = detailForKind('TURNOVER', result.banner, session);
    expect(detail).toContain('PICK BY');
    expect(detail).toContain(HOME);
    expect(detail).not.toContain(AWAY);
    expect(detail.toLowerCase()).not.toContain(result.banner.toLowerCase().replace('!', ''));
  });

  it('names the recovering team after a real lost fumble', () => {
    const session = committed('away');
    const result = session.snap({ force: { yards: 2, fumble: true, tackleDamage: 1 } });
    expect(result.fumble && result.turnover).toBe(true);
    expect(session.possession).toBe('home');
    const detail = detailForKind('FUMBLE', result.banner, session);
    expect(detail).toContain(HOME);
    expect(detail).not.toContain(AWAY);
    expect(detail).not.toBe(bannerTitle('FUMBLE'));
  });

  it('reports the safety scorer and the new score instead of echoing the headline', () => {
    const session = committed('home');
    session.los = 0;
    const result = session.snap({ force: { yards: -1, fumble: false, tackleDamage: 1 } });
    expect(result.safety).toBe(true);
    const detail = detailForKind('NEUTRAL', result.banner, session);
    expect(detail).toContain(AWAY);
    expect(detail).toContain(`${session.score.home}-${session.score.away}`);
    expect(detail.toLowerCase()).not.toBe(result.banner.toLowerCase());
  });

  it('credits the defense on turnover on downs, not the team that ran the play', () => {
    const session = committed('away');
    session.down = 4;
    session.yardsToGo = 30;
    const result = session.snap({ force: { yards: 1, fumble: false, tackleDamage: 1 } });
    expect(result.turnoverOnDowns).toBe(true);
    expect(result.offense).toBe('away');
    const detail = detailForKind('TURNOVER', result.banner, session);
    expect(detail).toContain(HOME);
    expect(detail).toContain('DOWNS');
    expect(detail).not.toContain(AWAY);
  });

  it('names the actual pick maker even when the ref kill prefixes the headline', () => {
    const session = committed('away', 'QUICK_SLANTS');
    const result = session.snap({
      force: {
        complete: false,
        sacked: false,
        intercepted: true,
        yards: 6,
        refKilled: true,
      },
    });
    expect(result.kind).toBe('INTERCEPTION');
    const detail = detailForKind('TURNOVER', result.banner, session);
    expect(detail).toContain('PICK BY');
    expect(detail).toContain(HOME);
    // Any assessed flag is preserved, not dropped in favour of the score.
    for (const penalty of result.penalties) expect(detail).toContain(penalty.text);
  });

  it('credits the offense when a dead interceptor fumbles the Pumpkin Bomb back', () => {
    const session = committed('away', 'QUICK_SLANTS');
    session.callNasty('away', 'PUMPKIN_BOMB_PASS');
    session.roster.home.player('DEFENSE', 'DB1').currentHp = 1;
    session.roster.home.player('DEFENSE', 'DB2').currentHp = 1;
    const result = session.snap({
      force: { complete: false, sacked: false, intercepted: true, yards: 10 },
    });
    expect(result.kind).toBe('INTERCEPTION');
    expect(result.fumble).toBe(true);
    expect(result.turnover).toBe(false);
    expect(session.possession).toBe('away');
    const detail = detailForKind('TURNOVER', result.banner, session);
    expect(detail).toContain(`PICK BY ${HOME}`); // the defense made the pick
    expect(detail).toContain(`${AWAY} RECOVERS`); // but the offense kept the loose ball
  });

  it('keeps FIELD GOAL in the detail for a make and a miss', () => {
    for (const good of [true, false]) {
      const session = committed('home', 'FIELD_GOAL');
      const result = session.snap({ force: { fieldGoalGood: good } });
      expect(result.kind).toBe('FIELD_GOAL');
      const detail = detailForKind('NEUTRAL', result.banner, session);
      expect(detail).toContain('FIELD GOAL');
      if (good) {
        expect(detail).toContain(HOME);
        expect(detail).toContain(`${session.score.home}-${session.score.away}`);
      } else {
        expect(detail).toContain('NO GOOD');
      }
      expect(detail.toLowerCase()).not.toBe(result.banner.toLowerCase());
    }
  });

  it('does not call an aborted kick a miss', () => {
    const session = committed('home', 'FIELD_GOAL');
    // A lethal hit on the kicker aborts the kick before it is committed.
    const result = session.snap({
      hazards: [{ team: 'home', side: 'OFFENSE', slot: 'QB', amount: 999, source: 'HAZARD' }],
    });
    expect(result.kind).toBe('FIELD_GOAL');
    expect(result.fumble).toBe(true);
    expect(result.fieldGoalGood).toBe(false);
    expect(result.banner).toContain('ABORTED');
    const detail = detailForKind('NEUTRAL', result.banner, session);
    expect(detail).toContain('NO KICK');
    expect(detail).not.toContain('NO GOOD');
  });

  it('does not call an aborted punt a normal punt', () => {
    const session = committed('away', 'PUNT');
    const result = session.snap({
      hazards: [{ team: 'away', side: 'OFFENSE', slot: 'QB', amount: 999, source: 'HAZARD' }],
    });
    expect(result.kind).toBe('PUNT');
    expect(result.fumble).toBe(true);
    expect(result.banner).toContain('ABORTED');
    const detail = detailForKind('NEUTRAL', result.banner, session);
    expect(detail).toContain('PUNT ABORTED');
  });

  /** Count non-overlapping occurrences of `needle` in `text`. */
  function occurrences(text: string, needle: string): number {
    return text.split(needle).length - 1;
  }

  /**
   * Arrange a hunted ref who is slain this play. `endPlay` always assesses a
   * Ref Bashing flag on a ref kill, so every ref-kill banner carries one.
   */
  function huntAndKill(session: GameSession, by: 'home' | 'away') {
    session.ref.startHunt(by);
  }

  /**
   * Each row drives a real hunted ref through a real snap and asserts the exact
   * detail string: the flag text appears exactly once, `REF DOWN ·` prefixes
   * the body, and the embedded play survives. Kicks set down 4 so the catalog
   * accepts them.
   */
  it.each([
    [
      'interception',
      'away',
      'QUICK_SLANTS',
      { complete: false, sacked: false, intercepted: true, yards: 6, refKilled: true },
      `REF DOWN · PICK BY ${HOME} · 5 Yards — Ref Bashing`,
    ],
    [
      'turnover on downs',
      'away',
      'INSIDE_GORE_RUN',
      { yards: 1, fumble: false, tackleDamage: 1, refKilled: true },
      `REF DOWN · ${HOME} TAKES OVER ON DOWNS · 5 Yards — Ref Bashing`,
    ],
    [
      'lost fumble',
      'away',
      'INSIDE_GORE_RUN',
      { yards: 2, fumble: true, tackleDamage: 1, refKilled: true },
      `REF DOWN · ${HOME} RECOVERS THE FUMBLE · 5 Yards — Ref Bashing`,
    ],
    [
      'missed field goal',
      'home',
      'FIELD_GOAL',
      { fieldGoalGood: false, refKilled: true },
      `REF DOWN · FIELD GOAL NO GOOD · ${HOME} MISSES · 5 Yards — Ref Bashing`,
    ],
    [
      'punt',
      'home',
      'PUNT',
      { refKilled: true },
      `REF DOWN · PUNT BY ${HOME} · 5 Yards — Ref Bashing`,
    ],
    [
      'routine run',
      'home',
      'INSIDE_GORE_RUN',
      { yards: 4, fumble: false, tackleDamage: 1, refKilled: true },
      `REF DOWN · ${HOME} · +4 YARDS · 5 Yards — Ref Bashing`,
    ],
    [
      'incomplete pass',
      'away',
      'QUICK_SLANTS',
      { complete: false, sacked: false, intercepted: false, refKilled: true },
      `REF DOWN · ${AWAY} · INCOMPLETE · 5 Yards — Ref Bashing`,
    ],
    [
      'sack',
      'away',
      'QUICK_SLANTS',
      { sacked: true, yards: -6, refKilled: true },
      `REF DOWN · ${AWAY} · SACKED! · 5 Yards — Ref Bashing`,
    ],
  ] as const)(
    'prints a ref-kill flag exactly once on a %s',
    (label, offense, play, force, expected) => {
      const session = committed(offense, play);
      if (play === 'FIELD_GOAL' || play === 'PUNT' || label === 'turnover on downs') {
        session.down = 4;
        session.yardsToGo = 30;
      }
      huntAndKill(session, offense);
      const result = session.snap({ force });
      expect(result.refKilled).toBe(true);
      expect(result.penalties.length).toBeGreaterThan(0);
      const flag = result.penalties[0]!.text;
      expect(flag).toBe('5 Yards — Ref Bashing');
      const detail = detailForKind(bannerKindForText(result.banner), result.banner, session);
      expect(detail).toBe(expected);
      expect(occurrences(detail, flag), detail).toBe(1);
    },
  );

  it('names the side on a ref-killed routine run when the flag is half-distance', () => {
    // A flag at half the distance to the goal (los = 0) still has appliedYards
    // > 0, and the banner still must name the side.
    const session = committed('home');
    session.los = 0;
    huntAndKill(session, 'home');
    const result = session.snap({
      force: { yards: 4, fumble: false, tackleDamage: 1, refKilled: true },
    });
    expect(result.refKilled).toBe(true);
    expect(result.penalties[0]!.text).toBe('5 Yards — Ref Bashing');
    const detail = detailForKind('REF_LIQUIDATED', result.banner, session);
    expect(detail).toBe(`REF DOWN · ${HOME} · +4 YARDS · 5 Yards — Ref Bashing`);
    expect(occurrences(detail, result.penalties[0]!.text), detail).toBe(1);
  });

  it('does not repeat the flag when the ref is also bribed (two-flag ref-kill)', () => {
    const session = committed('home', 'FIELD_GOAL');
    session.down = 4;
    session.yardsToGo = 30;
    huntAndKill(session, 'home');
    session.ref.bribe('away');
    const result = session.snap({ force: { fieldGoalGood: false, refKilled: true } });
    expect(result.refKilled).toBe(true);
    const detail = detailForKind('REF_LIQUIDATED', result.banner, session);
    expect(detail).toBe(`REF DOWN · FIELD GOAL NO GOOD · ${HOME} MISSES · 5 Yards — Ref Bashing`);
    for (const p of result.penalties) {
      expect(occurrences(detail, p.text)).toBeLessThanOrEqual(1);
    }
  });

  it('names the play on a ref-killed routine run without repeating the flag', () => {
    const session = committed('home');
    huntAndKill(session, 'home');
    const result = session.snap({
      force: { yards: 4, fumble: false, tackleDamage: 1, refKilled: true },
    });
    expect(result.banner).toMatch(/^REF LIQUIDATED! \+4 YARDS/);
    const detail = detailForKind('REF_LIQUIDATED', result.banner, session);
    expect(detail).toBe(`REF DOWN · ${HOME} · +4 YARDS · ${result.penalties[0]!.text}`);
  });

  it('marks a flag declined on a touchdown instead of showing it as assessed', () => {
    const session = committed('home');
    session.ref.bribe('home');
    const result = session.snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(result.touchdown).toBe(true);
    // Flags never take points off the board: GameSession scores them as 0 yards
    // and leaves them out of the headline.
    expect(result.penalties.length).toBeGreaterThan(0);
    expect(result.penalties[0]!.appliedYards).toBe(0);
    expect(result.banner).toBe('TOUCHDOWN!');
    const detail = detailForKind('TOUCHDOWN', result.banner, session);
    expect(detail).toBe(`${HOME} SCORES · 6-0 · ${result.penalties[0]!.text} (DECLINED)`);
    expect(occurrences(detail, 'DECLINED')).toBe(1);
  });

  it('marks a flag declined on a scored field goal and a safety (ref kill)', () => {
    const fg = committed('home', 'FIELD_GOAL');
    huntAndKill(fg, 'home');
    const made = fg.snap({ force: { fieldGoalGood: true, refKilled: true } });
    expect(made.fieldGoalGood).toBe(true);
    expect(made.penalties[0]!.appliedYards).toBe(0);
    const fgDetail = detailForKind('NEUTRAL', made.banner, fg);
    expect(fgDetail).toBe(`FIELD GOAL BY ${HOME} · 3-0 · ${made.penalties[0]!.text} (DECLINED)`);
    expect(occurrences(fgDetail, made.penalties[0]!.text)).toBe(1);

    const sf = committed('home');
    sf.los = 0;
    huntAndKill(sf, 'home');
    const safety = sf.snap({
      force: { yards: -1, fumble: false, tackleDamage: 1, refKilled: true },
    });
    expect(safety.safety).toBe(true);
    expect(safety.penalties[0]!.appliedYards).toBe(0);
    const sfDetail = detailForKind('NEUTRAL', safety.banner, sf);
    expect(sfDetail).toContain('DECLINED');
    expect(occurrences(sfDetail, safety.penalties[0]!.text)).toBe(1);
  });

  it('shows a flag assessed in a non-scoring play as itself, not DECLINED', () => {
    // A half-the-distance flag at the goal line applies 0 yards on a play that
    // did not score: the flag was assessed, not declined. (Real flag strings
    // make this hard to reach with the seeded sim, so build the committed
    // result shape `finishPlay` writes and tie it to its own banner.)
    const base = new GameSession({ seed: 7 });
    base.coinToss('home');
    const banner = 'REF LIQUIDATED! +4 YARDS · 5 Yards — Ref Bashing';
    const ctx = {
      cfg: base.cfg,
      score: base.score,
      possession: base.possession,
      lastResult: {
        playNumber: 1,
        kind: 'RUN',
        offense: 'home',
        defense: 'away',
        yards: 4,
        touchdown: false,
        safety: false,
        fieldGoalGood: false,
        fumble: false,
        turnover: false,
        turnoverOnDowns: false,
        touchback: false,
        refKilled: true,
        penalties: [
          {
            kind: 'REF_BASHING',
            against: 'home',
            yards: 5,
            label: 'Ref Bashing',
            text: '5 Yards — Ref Bashing',
            appliedYards: 0,
          },
        ],
        banner,
      },
    } as unknown as Parameters<typeof detailForKind>[2];
    const detail = detailForKind('REF_LIQUIDATED', banner, ctx);
    expect(detail).toBe(`REF DOWN · ${HOME} · +4 YARDS · 5 Yards — Ref Bashing`);
    expect(detail).not.toContain('DECLINED');
  });

  it('does not print the previous play on a period-break banner', () => {
    // lastResult survives the play-over state through the quarter wind-down.
    const session = committed('home');
    const result = session.snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(result.touchdown).toBe(true);
    expect(session.lastResult).toBe(result); // still the touchdown result

    // bannerKindForText('HALF TIME · ...') = HALFTIME
    const halftime = `HALF TIME · ${HOME} 6 — 0 ${AWAY} · ${AWAY} get the ball`;
    expect(detailForKind('HALFTIME', halftime, session)).toBe(
      `${HOME} 6 — 0 ${AWAY} · ${AWAY} get the ball`,
    );

    // A period line misrouted to NEUTRAL/or any non-break kind is returned verbatim,
    // never rewritten into the last touchdown's scorer/score.
    const quarterEnd = `END OF Q1 · ${HOME} 6 — 0 ${AWAY}`;
    expect(detailForKind('QUARTER_END', quarterEnd, session)).toBe(`${HOME} 6 — 0 ${AWAY}`);
    expect(detailForKind('NEUTRAL', quarterEnd, session)).toBe(quarterEnd);
  });

  it('does not rewrite a PAT result banner into the touchdown result', () => {
    const session = committed('home');
    const td = session.snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(td.touchdown).toBe(true);
    for (const pat of [
      'EXTRA POINT GOOD! +1',
      'PAT FAILED!',
      '2-PT CONVERSION GOOD! +2',
      '2-PT CONVERSION FAILED!',
    ]) {
      expect(detailForKind('NEUTRAL', pat, session)).toBe(pat);
    }
  });

  it('does not rewrite the literal INCOMPLETE banner after a ref-killed down', () => {
    const session = committed('away', 'QUICK_SLANTS');
    huntAndKill(session, 'away');
    const result = session.snap({
      force: { complete: false, sacked: false, intercepted: false, refKilled: true },
    });
    expect(result.refKilled).toBe(true);
    // The endDownFromPass fallback shows the literal text 'INCOMPLETE'.
    expect(detailForKind('NEUTRAL', 'INCOMPLETE', session)).toBe('INCOMPLETE');
    // A stray literal with the prior result still set is not rewritten either.
    expect(detailForKind('NEUTRAL', 'PLAYER LIQUIDATED!', session)).toBe('PLAYER LIQUIDATED!');
  });

  it('strips every penalty suffix even when one flag text is a suffix of another', () => {
    // Two flags where one text ends with the other: the old single-pass strip
    // removed only the shorter suffix and left the longer one in the play text,
    // then re-appended both flags — printing a flag twice.
    const base = new GameSession({ seed: 7 });
    base.coinToss('home');
    base.kickoff({ touchback: true });
    const fake = {
      cfg: base.cfg,
      score: base.score,
      possession: base.possession,
      lastResult: {
        ...base.lastResult,
        kind: 'RUN',
        offense: 'home',
        defense: 'away',
        yards: 4,
        touchdown: false,
        safety: false,
        fieldGoalGood: false,
        fumble: false,
        turnover: false,
        turnoverOnDowns: false,
        touchback: false,
        refKilled: true,
        penalties: [
          {
            kind: 'REF_BASHING',
            against: 'home',
            yards: 15,
            label: 'Ref Bashing',
            text: '15 Yards — Ref Bashing',
            appliedYards: 15,
          },
          {
            kind: 'REF_BASHING',
            against: 'home',
            yards: 5,
            label: 'Ref Bashing',
            text: '5 Yards — Ref Bashing',
            appliedYards: 5,
          },
        ],
        banner: 'REF LIQUIDATED! +4 YARDS · 15 Yards — Ref Bashing · 5 Yards — Ref Bashing',
      },
    } as unknown as Parameters<typeof detailForKind>[2];
    const detail = detailForKind('REF_LIQUIDATED', fake!.lastResult!.banner, fake);
    expect(detail).toBe(
      `REF DOWN · ${HOME} · +4 YARDS · 15 Yards — Ref Bashing · 5 Yards — Ref Bashing`,
    );
    // Count whole flag tokens, not substrings ('5 Yards' sits inside '15 Yards').
    const tokens = detail.split(' · ');
    expect(tokens.filter((t) => t === '15 Yards — Ref Bashing').length, detail).toBe(1);
    expect(tokens.filter((t) => t === '5 Yards — Ref Bashing').length, detail).toBe(1);
  });
});
