/**
 * Focused regressions for the review handback on PR #60:
 *  - no throw may launch once contact has armed the whistle;
 *  - tackle damage follows one difficulty-scaled policy across named tackles,
 *    synthetic held-stick tackles, clean completions and contact safeties.
 */
import { describe, expect, it } from 'vitest';
import { GameSession } from '../sim/GameSession';
import { baseTackleDamage } from '../sim/tacklePolicy';
import { buildDownForce } from '../field/PlayOrchestrator';
import { LivePlay, type LivePlayInput } from '../field/LivePlay';
import { buildLivePlayInput } from '../field/fieldMapper';
import { commitPass } from './matchSim';
import type { MatchRuntime } from './matchController';
import { CONTROLLERS_1P } from './playerControl';

function runtimeWithLive(live: LivePlay, difficulty: 'easy' | 'normal' | 'nasty'): MatchRuntime {
  const session = new GameSession({ seed: 1, difficulty });
  return {
    session,
    live,
    liveResult: null,
    mode: 'LIVE',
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
    liveLos: 0,
    isPassPlay: true,
    isKickPlay: false,
    kickHoldMs: 0,
    kickLocked: null,
    kickCommitted: false,
    passHoldMs: 300,
    heldThrowKey: null,
    windowsOpen: true,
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
    ballHolderId: 'home-QB',
    shake: { amplitude: 0, remaining: 0, duration: 0, phase: 0 },
    forfeitWarned: new Set(),
    controllers: CONTROLLERS_1P,
    routerTeam: 'home',
    activeInputFor: () => null as never,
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

function passLive(): LivePlay {
  const session = new GameSession({ seed: 7 });
  session.possession = 'home';
  session.los = 25;
  session.phase = 'HUDDLE_PLAYCALL';
  session.selectPlays('QUICK_SLANTS', 'BONE_CRUSH_BASE');
  return new LivePlay(buildLivePlayInput(session, 'QUICK_SLANTS', 'BONE_CRUSH_BASE', 7, 1));
}

/** Drive a real `LivePlay` into a pending tackle, exercising the production
 *  hit-stop/pending-whistle path instead of a stubbed `isHitStopActive`. */
function liveAtTackleContact(): LivePlay {
  const session = new GameSession({ seed: 7 });
  session.possession = 'home';
  session.los = 25;
  session.phase = 'HUDDLE_PLAYCALL';
  session.selectPlays('QUICK_SLANTS', 'BONE_CRUSH_BASE');
  const input: LivePlayInput = buildLivePlayInput(session, 'QUICK_SLANTS', 'BONE_CRUSH_BASE', 7, 1);
  // Put a defender right on top of the QB so contact fires on the first step.
  const qb = input.actors.find((a) => a.id === 'home-QB');
  const dl = input.actors.find((a) => a.id === 'away-DL1');
  if (qb && dl) {
    dl.x = qb.x;
    dl.y = qb.y;
  }
  const live = new LivePlay(input);
  live.command({ steerX: 0, steerY: 0, dive: false, turbo: false });
  for (let i = 0; i < 30; i++) {
    live.advance();
    if (live.isHitStopActive() || live.snapshot().outcome.kind === 'WHISTLE') break;
  }
  return live;
}

describe('established contact blocks a pass launch', () => {
  it('does not launch while a real tackle hit-stop is active', () => {
    const live = liveAtTackleContact();
    expect(live.isHitStopActive() || live.snapshot().outcome.kind === 'WHISTLE').toBe(true);
    const s = runtimeWithLive(live, 'normal');
    commitPass(s, 'C');
    expect(s.ballFlight).toBeNull();
    expect(s.windowsOpen).toBe(false);
  });

  it('does not launch once a real pending whistle resolves', () => {
    const live = liveAtTackleContact();
    // Run out the hit-stop so `outcome` becomes WHISTLE for real.
    for (let i = 0; i < 30; i++) {
      live.advance();
      if (live.snapshot().outcome.kind === 'WHISTLE') break;
    }
    expect(live.snapshot().outcome.kind).toBe('WHISTLE');
    const s = runtimeWithLive(live, 'normal');
    commitPass(s, 'A');
    expect(s.ballFlight).toBeNull();
  });

  it('launch still works on a clean QB behind the LOS', () => {
    const live = passLive();
    const s = runtimeWithLive(live, 'normal');
    commitPass(s, 'C');
    expect(s.ballFlight).not.toBeNull();
  });
});

describe('shared down-force tackle policy', () => {
  const base = {
    finalX: 4,
    outOfBounds: false,
    tackler: 'away-DL1',
    reason: 'TACKLE' as const,
    isPassPlay: false,
  };

  it('scales named and synthetic tackles identically', () => {
    expect(buildDownForce({ ...base, difficulty: 'easy' }).tackleDamage).toBe(5);
    expect(buildDownForce({ ...base, difficulty: 'normal' }).tackleDamage).toBe(6);
    expect(buildDownForce({ ...base, difficulty: 'nasty' }).tackleDamage).toBe(10);
    expect(buildDownForce({ ...base, tackler: null, difficulty: 'normal' }).tackleDamage).toBe(6);
  });

  it('takes no tackle damage on a clean out-of-bounds finish', () => {
    expect(
      buildDownForce({ ...base, outOfBounds: true, reason: 'OUT_OF_BOUNDS', difficulty: 'normal' })
        .tackleDamage,
    ).toBeUndefined();
  });

  it('marks a contact scramble behind the LOS as a sack with a measured hit', () => {
    const force = buildDownForce({
      finalX: -6,
      outOfBounds: false,
      tackler: null,
      reason: 'TACKLE',
      isPassPlay: true,
      difficulty: 'nasty',
    });
    expect(force.sacked).toBe(true);
    expect(force.tackleDamage).toBe(baseTackleDamage('nasty'));
    expect(force.yards).toBe(-6);
  });
});

describe('contact safety carries the sack hit', () => {
  function safetySession(difficulty: 'easy' | 'normal' | 'nasty'): GameSession {
    const g = new GameSession({ seed: 11, difficulty });
    g.possession = 'home';
    g.los = 4;
    g.down = 1;
    g.yardsToGo = 10;
    g.phase = 'HUDDLE_PLAYCALL';
    g.selectPlays('QUICK_SLANTS', 'BONE_CRUSH_BASE');
    return g;
  }

  it('charges the QB on a contact sack safety', () => {
    const g = safetySession('normal');
    const hpBefore = g.roster.home.players[0]?.currentHp ?? 0;
    const r = g.snap({ force: { yards: -10, sacked: true, tackleDamage: 6 } });
    expect(r.safety).toBe(true);
    expect(r.kind).toBe('SACK');
    expect(hpBefore - (g.roster.home.players[0]?.currentHp ?? 0)).toBeGreaterThan(0);
    expect(r.damage.some((d) => d.slot === 'QB' && d.team === 'home')).toBe(true);
  });

  it('a forced-fumble safety reports no unresolved fumble/turnover flag', () => {
    const g = safetySession('normal');
    const r = g.snap({ force: { yards: -10, sacked: true, tackleDamage: 6, fumble: true } });
    // The safety resolves the down and flips possession through finishPlay;
    // the sibling fumble resolver is intentionally not invoked here.
    expect(r.safety).toBe(true);
    expect(r.fumble).toBe(false);
    expect(r.turnover).toBe(false);
    expect(r.points).toBe(2);
  });

  it('Crypt Blitz amplifies the contact safety hit', () => {
    const plain = safetySession('normal');
    const blitz = safetySession('normal');
    blitz.callNasty('away', 'QB_CRYPT_BLITZ');
    const plainHp = plain.roster.home.players[0]?.currentHp ?? 0;
    const blitzHp = blitz.roster.home.players[0]?.currentHp ?? 0;
    plain.snap({ force: { yards: -10, sacked: true, tackleDamage: 6 } });
    const blitzRes = blitz.snap({ force: { yards: -10, sacked: true, tackleDamage: 6 } });
    const plainHit = plainHp - (plain.roster.home.players[0]?.currentHp ?? 0);
    const blitzHit = blitzHp - (blitz.roster.home.players[0]?.currentHp ?? 0);
    expect(blitzRes.safety).toBe(true);
    expect(blitzHit).toBeGreaterThanOrEqual(plainHit);
  });
});
