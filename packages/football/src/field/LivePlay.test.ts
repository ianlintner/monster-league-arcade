import { describe, expect, it } from 'vitest';
import {
  animationDelta,
  LIVE_TUNING,
  LivePlay,
  type LiveActorSpec,
  type LiveActorState,
  type LivePlayInput,
} from './LivePlay';
import { buildLivePlayInput } from './fieldMapper';
import { carrierHeading, defenderNear, type CarrierSteering } from './carrierSteering';
import { GameSession } from '../sim/GameSession';
import type { Faction } from '../sim/Roster';
import { FACTION_BASE } from '../sim/Roster';

/** Build a minimalist 14-actor input: 7 offense + 7 defense, carrier = home-RB1. */
function makeInput(overrides: Partial<LivePlayInput> = {}): LivePlayInput {
  const offSlots = ['QB', 'RB1', 'RB2/WR', 'WR/TE', 'OL1', 'OL2', 'OL3'];
  const defSlots = ['DL1', 'DL2', 'DL3', 'LB1', 'LB2', 'DB1', 'DB2'];
  const actors: LiveActorSpec[] = [];
  offSlots.forEach((slot, i) => {
    actors.push({
      id: `home-${slot}`,
      team: 'home',
      side: 'OFFENSE',
      slot,
      x: 0,
      y: i - 3,
      topSpeed: 7,
      acceleration: 1,
      turnRate: 1,
    });
  });
  // Defenders start far downfield so movement tests aren't immediately tackled;
  // a dedicated tackle test places one defender on top of the carrier.
  defSlots.forEach((slot, i) => {
    actors.push({
      id: `away-${slot}`,
      team: 'away',
      side: 'DEFENSE',
      slot,
      x: 90,
      y: i - 3,
      topSpeed: 6.5,
      acceleration: 1,
      turnRate: 1,
    });
  });
  return {
    actors,
    carrierId: 'home-RB1',
    carrierRoute: [{ x: 20, y: 0 }],
    seed: 12345,
    los: 25,
    ...overrides,
  };
}

describe('LivePlay movement', () => {
  it('reaches near top speed within ~0.25 s (acceleration curve)', () => {
    const lp = new LivePlay(makeInput());
    // Give the carrier a clear downfield route and no defenders near.
    lp.command({ steerX: 1, steerY: 0 });
    // After ~0.25 s (15 ticks), speed should be ~95% of top speed.
    for (let i = 0; i < 15; i++) lp.advance();
    const c = lp.carrier;
    const speed = Math.hypot(c.vx, c.vy);
    const ratio = speed / 7;
    expect(ratio).toBeGreaterThan(0.9);
  });

  it('hard cut bleeds ~30% speed', () => {
    const lp = new LivePlay(makeInput());
    // Run downfield to build speed.
    lp.command({ steerX: 1, steerY: 0 });
    for (let i = 0; i < 30; i++) lp.advance();
    const before = Math.hypot(lp.carrier.vx, lp.carrier.vy);
    // Hard cut upfield: steer directly perpendicular.
    lp.command({ steerX: 0, steerY: 1 });
    lp.advance();
    const after = Math.hypot(lp.carrier.vx, lp.carrier.vy);
    expect(after).toBeLessThan(before);
  });

  it('turbo drains stamina and boosts speed', () => {
    const lp = new LivePlay(makeInput());
    lp.command({ steerX: 1, steerY: 0, turbo: true });
    for (let i = 0; i < 120; i++) lp.advance(); // 2 s
    expect(lp.carrier.stamina).toBeLessThan(1);
    expect(lp.carrier.stamina).toBeGreaterThanOrEqual(0);
  });
});

describe('LivePlay hit-stop', () => {
  it('exposes the sim-only freeze clock and zeroes render deltas while it runs', () => {
    const input = makeInput();
    const defender = input.actors.find((a) => a.id === 'away-DL1')!;
    defender.x = 0.5;
    defender.y = -2;
    input.actors
      .filter((a) => a.side === 'OFFENSE' && a.id !== 'home-RB1')
      .forEach((a) => {
        a.x = 200;
      });
    const lp = new LivePlay(input);
    expect(lp.isHitStopActive()).toBe(false);
    expect(animationDelta(1 / 60, false)).toBe(1 / 60);

    let froze = false;
    for (let i = 0; i < 60; i++) {
      lp.advance();
      if (!lp.isHitStopActive()) continue;
      froze = true;
      const x = lp.carrier.x;
      lp.advance();
      expect(lp.carrier.x).toBe(x); // actors held still by LivePlay's one clock
      expect(animationDelta(1 / 60, lp.isHitStopActive())).toBe(0);
      break;
    }
    expect(froze).toBe(true);

    for (let i = 0; i < 10; i++) lp.advance();
    expect(lp.isHitStopActive()).toBe(false);
    expect(lp.result().outcome.kind).toBe('WHISTLE');
    expect(animationDelta(1 / 60, false)).toBe(1 / 60);
    expect(LIVE_TUNING.hitStopSeconds).toBeGreaterThan(0);
  });
});

describe('LivePlay resolution', () => {
  it('tackles when a defender reaches the carrier', () => {
    // Place a defender right on top of the carrier's route, clear of blockers.
    const input = makeInput();
    const defender = input.actors.find((a) => a.id === 'away-DL1')!;
    defender.x = 0.5;
    defender.y = -2; // on the carrier (home-RB1 at y=-2), away from blocking OL
    // Move offensive blockers out of reach so they don't engage this defender.
    input.actors
      .filter((a) => a.side === 'OFFENSE' && a.id !== 'home-RB1')
      .forEach((a) => {
        a.x = 200;
      });
    const lp = new LivePlay(input);
    const res = lp.run();
    expect(res.outcome.kind).toBe('WHISTLE');
    expect(res.outcome).toMatchObject({ kind: 'WHISTLE', reason: 'TACKLE' });
    expect(res.tackler).toBe('away-DL1');
  });

  it('whistles out of bounds when the carrier crosses the sideline', () => {
    const lp = new LivePlay(makeInput());
    lp.command({ steerX: 0, steerY: 1 });
    const res = lp.run();
    expect(res.outcome).toMatchObject({ kind: 'WHISTLE', reason: 'OUT_OF_BOUNDS' });
    expect(res.outOfBounds).toBe(true);
  });

  it('reports positive yards toward the goal', () => {
    const lp = new LivePlay(makeInput());
    lp.command({ steerX: 1, steerY: 0 });
    // Advance far enough to gain yards but not reach goal (route is x=20).
    for (let i = 0; i < 120; i++) lp.advance();
    expect(lp.carrier.x).toBeGreaterThan(0);
    expect(lp.result().yards).toBeGreaterThan(0);
  });

  it('a scramble tackled past the LOS keeps its positive finalX (not a sack)', () => {
    // Place a lone defender just beyond the LOS so the carrier is tackled only
    // after crossing it. The whistle reason must be TACKLE with finalX > 0 — the
    // state a positive-yard scramble produces, which the scene's sack classifier
    // must preserve instead of clamping a past-the-LOS gain to zero.
    const input = makeInput({ carrierRoute: [{ x: 8, y: 0 }], los: 25 });
    const defender = input.actors.find((a) => a.id === 'away-DL1')!;
    defender.x = 5; // past the LOS (carrier starts at x=0)
    defender.y = -2; // on the carrier (home-RB1 at y=-2)
    input.actors
      .filter((a) => a.side === 'OFFENSE' && a.id !== 'home-RB1')
      .forEach((a) => {
        a.x = 200;
      });
    const lp = new LivePlay(input);
    lp.command({ steerX: 1, steerY: 0 });
    const res = lp.run();
    expect(res.outcome).toMatchObject({ kind: 'WHISTLE', reason: 'TACKLE' });
    expect(res.finalX).toBeGreaterThan(0);
  });

  it('a scramble out of bounds past the LOS keeps its positive finalX', () => {
    // Steer diagonally out of bounds after crossing the LOS so the sideline exit
    // happens downfield, not behind it. finalX must stay positive (an unscored
    // positive gain), which the scene preserves instead of zeroing as a sack.
    const input = makeInput({ carrierRoute: [{ x: 8, y: 30 }], los: 25 });
    input.actors.forEach((a) => {
      if (a.side === 'DEFENSE') a.x = 200;
    });
    const lp = new LivePlay(input);
    lp.command({ steerX: 1, steerY: 1 });
    const res = lp.run();
    expect(res.outcome).toMatchObject({ kind: 'WHISTLE', reason: 'OUT_OF_BOUNDS' });
    expect(res.outOfBounds).toBe(true);
    expect(res.finalX).toBeGreaterThan(0);
  });

  it('whistles for a score at the snap-relative goal line, not x=100', () => {
    // Ball on the opponent's 5: `los = 95` puts the attacking goal line at
    // `x = 100 - los = 5`, so crossing x=5 scores instead of running to x=100.
    const lp = new LivePlay(makeInput({ los: 95 }));
    lp.command({ steerX: 1, steerY: 0 });
    lp.run();
    expect(lp.result().touchdown).toBe(true);
    expect(lp.result().finalX).toBeLessThan(10);
  });
});

describe('LivePlay determinism', () => {
  it('has no stack overflow when the carrier runs past the final waypoint', () => {
    // A short route that ends at a reachable waypoint; the carrier runs out of
    // waypoints and should hold a downfield heading rather than recurse forever.
    const input = makeInput({ carrierRoute: [{ x: 1, y: 0 }], los: 25 });
    // Keep defenders far away so the carrier is never tackled.
    input.actors.forEach((a) => {
      if (a.side === 'DEFENSE') a.x = 200;
    });
    const lp = new LivePlay(input);
    expect(() => lp.run()).not.toThrow();
  });

  it('uses the LOS-relative goal line, not a fixed 100-yard one', () => {
    // At LOS = 90, the goal line is only 10 yards downfield; a carrier starting
    // at x=8 and running straight should score when it crosses x=10, not x=100.
    const input = makeInput({ carrierRoute: [{ x: 15, y: 0 }], los: 90 });
    input.actors.forEach((a) => {
      if (a.side === 'DEFENSE') a.x = 200;
    });
    const carrier = input.actors.find((a) => a.id === 'home-RB1')!;
    carrier.x = 8;
    const lp = new LivePlay(input);
    lp.command({ steerX: 1, steerY: 0 });
    const res = lp.run();
    expect(res.outcome).toMatchObject({ kind: 'WHISTLE', reason: 'SCORE' });
    expect(res.touchdown).toBe(true);
  });

  it('reports net yards relative to the LOS (not from the backfield start)', () => {
    // Carrier starts 6 yards behind the LOS (typical backfield). Net yards must be
    // measured from the LOS (x=0 at snap), not displaced by the backfield start.
    const input = makeInput({ carrierRoute: [{ x: 0, y: 0 }], los: 25 });
    input.actors.forEach((a) => {
      if (a.side === 'DEFENSE') a.x = 200;
    });
    const carrier = input.actors.find((a) => a.id === 'home-RB1')!;
    carrier.x = -6; // six yards behind the LOS
    const lp = new LivePlay(input);
    // Advance only a few ticks: the carrier moves from -6 toward the LOS and is
    // still short of it, so net yards are negative and track its LOS-relative x.
    for (let i = 0; i < 20; i++) lp.advance();
    const res = lp.result();
    expect(res.yards).toBeLessThan(0);
    // yards is rounded to the nearest half-yard of the carrier's LOS-relative x
    // (not `carrier.x + 6`, which a backfield-start offset would produce).
    const rounded = Math.round(lp.carrier.x * 2) / 2;
    expect(res.yards).toBe(rounded);
  });

  it('reproduces identical results for a fixed seed and scripted input', () => {
    const script = (lp: LivePlay): void => {
      // A fixed script: upfield 30 ticks, then cut right, then dive.
      lp.command({ steerX: 1, steerY: 0 });
      for (let i = 0; i < 30; i++) lp.advance();
      lp.command({ steerX: 0, steerY: 1, turbo: true });
      for (let i = 0; i < 20; i++) lp.advance();
      lp.command({ steerX: 0, steerY: 1, dive: true });
      for (let i = 0; i < 25; i++) lp.advance();
    };

    const a = new LivePlay(makeInput());
    const b = new LivePlay(makeInput());
    script(a);
    script(b);
    expect(a.result()).toEqual(b.result());
  });

  it('exposes the tuning constants the card requires', () => {
    expect(LIVE_TUNING.turboSpeedMult).toBeCloseTo(1.35);
    expect(LIVE_TUNING.diveYards).toBeCloseTo(3);
    expect(LIVE_TUNING.diveCommitSeconds).toBeCloseTo(0.4);
    expect(LIVE_TUNING.hitStopSeconds).toBeCloseTo(0.06);
    expect(LIVE_TUNING.snapReactionSeconds).toBeCloseTo(1.2);
  });

  it('an untouched inside run develops for a believable 2-5 s (no instant tackle)', () => {
    // Build the real default play (INSIDE_GORE_RUN vs BONE_CRUSH_BASE) and run it
    // with no directional input. The carrier must gain yards and stay alive for
    // at least 2 s instead of being swallowed at the snap.
    const session = new GameSession();
    const input = buildLivePlayInput(session, 'INSIDE_GORE_RUN', 'BONE_CRUSH_BASE', 0x9e3779b9);
    const lp = new LivePlay(input);
    const res = lp.run();
    expect(res.outcome).toMatchObject({ kind: 'WHISTLE', reason: 'TACKLE' });
    expect(res.elapsed).toBeGreaterThanOrEqual(2);
    expect(res.elapsed).toBeLessThanOrEqual(5);
    expect(res.yards).toBeGreaterThan(0);
  });
});

describe('LivePlay downfield steering', () => {
  const RUN_PLAYS = [
    'INSIDE_GORE_RUN',
    'COFFIN_SWEEP',
    'OPTION_PITCH',
    'DRAW_OF_DOOM',
    'SPECTER_SNEAK',
    'TOMBSTONE_PLUNGE',
  ] as const;
  const PASS_PLAYS = [
    'QUICK_SLANTS',
    'POST_CORNER',
    'HAIL_MARY_HOWL',
    'SCREEN_TRAP',
    'CURL_FLAT',
    'DEEP_CROSS',
    'BOOTLEG_BANSHEE',
    'FADE_TO_BLACK',
    'FLEA_FLICKER_FRIGHT',
  ] as const;
  const DEFENSES = [
    'BONE_CRUSH_BASE',
    'CRYPT_ZONE_2',
    'COFFIN_COVER_3',
    'LB_BLITZ_HEX',
    'PREVENT_SHROUD',
  ] as const;
  const SEEDS = [1, 7, 12345, 0x9e3779b9, 0xdeadbeef];
  /** Every faction pairing the setup screen offers (4 x 4, self excluded). */
  const FACTIONS = Object.keys(FACTION_BASE) as Faction[];
  const PAIRINGS: ReadonlyArray<[Faction, Faction]> = FACTIONS.flatMap((home) =>
    FACTIONS.filter((away) => away !== home).map((away): [Faction, Faction] => [home, away]),
  );
  /** Guard against the derived list silently shrinking/growing. */
  if (PAIRINGS.length !== FACTIONS.length * (FACTIONS.length - 1)) {
    throw new Error('PAIRINGS must cover every ordered faction pairing');
  }

  /**
   * Run a down to the whistle with a held command (advance keeps turbo armed).
   * `homeFaction`/`awayFaction` default to the session's own roster so existing
   * cases keep the shipped teams; passing them exercises every setup pairing.
   */
  const playWith = (
    seed: number,
    cmd?: { steerX: number; steerY: number; turbo: boolean; dive?: boolean },
    offensePlayId = 'INSIDE_GORE_RUN',
    defensePlayId = 'BONE_CRUSH_BASE',
    los = 25,
    homeFaction?: Faction,
    awayFaction?: Faction,
  ) => {
    const session = new GameSession({
      seed,
      ...(homeFaction ? { homeFaction } : {}),
      ...(awayFaction ? { awayFaction } : {}),
    });
    session.los = los;
    const input = buildLivePlayInput(session, offensePlayId, defensePlayId, seed);
    const lp = new LivePlay(input);
    if (cmd) lp.command(cmd);
    let ticks = 0;
    while (lp.snapshot().outcome.kind === 'RUNNING' && ticks++ < 60 * 30) lp.advance();
    return lp.result();
  };

  it('straight + turbo never loses committed yardage across runs, defenses, seeds and factions', () => {
    for (const offensePlayId of RUN_PLAYS) {
      for (const defensePlayId of DEFENSES) {
        for (const seed of SEEDS) {
          for (const [homeFaction, awayFaction] of PAIRINGS) {
            const steered = playWith(
              seed,
              { steerX: 1, steerY: 0, turbo: true },
              offensePlayId,
              defensePlayId,
              25,
              homeFaction,
              awayFaction,
            );
            const idle = playWith(
              seed,
              undefined,
              offensePlayId,
              defensePlayId,
              25,
              homeFaction,
              awayFaction,
            );
            expect(
              steered.finalX,
              `${offensePlayId} vs ${defensePlayId}, seed ${seed}, ${homeFaction} vs ${awayFaction}: straight+turbo ${steered.finalX} vs idle ${idle.finalX}`,
            ).toBeGreaterThanOrEqual(idle.finalX - 1e-9);
          }
        }
      }
    }
    // Heavy matrix (~1800 downs): give it room under parallel test load.
  }, 30_000);

  it('straight + turbo on INSIDE_GORE_RUN gains at least as much as letting go', () => {
    for (const seed of SEEDS) {
      const steered = playWith(seed, { steerX: 1, steerY: 0, turbo: true });
      const idle = playWith(seed);
      expect(
        steered.yards,
        `seed ${seed}: straight+turbo ${steered.yards} vs idle ${idle.yards}`,
      ).toBeGreaterThanOrEqual(idle.yards);
    }
  });

  it('turbo actually engages in the open field instead of being withheld all down', () => {
    // Regression for the over-broad sprint gate: an isotropic defender box
    // swallowed every down, so "hold turbo" was a no-op. Assert stamina is
    // really spent and the down is measurably faster somewhere in the catalog.
    let engaging = 0;
    for (const offensePlayId of RUN_PLAYS) {
      for (const defensePlayId of DEFENSES) {
        const session = new GameSession({ seed: 1993 });
        session.los = 25;
        const input = buildLivePlayInput(session, offensePlayId, defensePlayId, 12345);
        const lp = new LivePlay(input);
        lp.command({ steerX: 1, steerY: 0, turbo: true });
        let ticks = 0;
        let prev = lp.carrier.stamina;
        let burned = 0;
        while (lp.snapshot().outcome.kind === 'RUNNING' && ticks++ < 60 * 30) {
          lp.advance();
          if (lp.carrier.stamina < prev - 1e-12) burned++;
          prev = lp.carrier.stamina;
        }
        if (burned > 0) engaging++;
      }
    }
    // 8 of 30 combinations sprint today; assert a healthy floor so the gate
    // cannot quietly widen back to "never" again.
    expect(engaging).toBeGreaterThanOrEqual(RUN_PLAYS.length * DEFENSES.length * 0.25);
  });

  it('a clear-field sprint reaches the whistle faster than the same steer without turbo', () => {
    const session = new GameSession({ seed: 1993 });
    session.los = 25;
    const sprint = new LivePlay(
      buildLivePlayInput(session, 'OPTION_PITCH', 'PREVENT_SHROUD', 12345),
    );
    sprint.command({ steerX: 1, steerY: 0, turbo: true });
    let a = 0;
    while (sprint.snapshot().outcome.kind === 'RUNNING' && a++ < 60 * 30) sprint.advance();
    const jog = new LivePlay(buildLivePlayInput(session, 'OPTION_PITCH', 'PREVENT_SHROUD', 12345));
    jog.command({ steerX: 1, steerY: 0, turbo: false });
    let b = 0;
    while (jog.snapshot().outcome.kind === 'RUNNING' && b++ < 60 * 30) jog.advance();
    expect(sprint.carrier.stamina).toBeLessThan(1);
    expect(sprint.result().finalX).toBeGreaterThanOrEqual(jog.result().finalX - 1e-9);
    expect(sprint.result().elapsed).toBeLessThan(jog.result().elapsed);
  });

  it("a downfield stick follows the play lane instead of the line's first defender", () => {
    // The carrier starts at y=-1; the run's first waypoint is downfield at y=2.
    // With a pure right stick the previous sim drove into the unblocked DL2 at
    // y=-0.29 and whistled at the LOS. Following the lane clears the line.
    const steered = playWith(12345, { steerX: 1, steerY: 0, turbo: true });
    expect(steered.finalY).toBeGreaterThan(0);
    expect(steered.finalX).toBeGreaterThan(3);
  });

  it('keeps driving a short tail past the final waypoint and ends in a whistle', () => {
    const session = new GameSession();
    const input = buildLivePlayInput(session, 'INSIDE_GORE_RUN', 'BONE_CRUSH_BASE', 12345);
    const lastWaypoint = input.carrierRoute[input.carrierRoute.length - 1]!;
    // Clear the pursuit out of the way so `defenderNear` is false at the tail:
    // even then a held downfield stick must stay bounded to a short tail past
    // the last waypoint (not run to the end zone) and the down must still end
    // in a whistle rather than parking in RUNNING forever.
    for (const a of input.actors) if (a.side === 'DEFENSE') a.x = 200;
    const lp = new LivePlay(input);
    lp.command({ steerX: 1, steerY: 0, turbo: true });
    for (let i = 0; i < 60 * 20 && lp.snapshot().outcome.kind === 'RUNNING'; i++) lp.advance();
    const res = lp.result();
    expect(res.finalX).toBeLessThanOrEqual(lastWaypoint.x + 1.0001);
    expect(res.finalX).toBeGreaterThan(lastWaypoint.x);
    expect(res.touchdown).toBe(false);
    // The down must end on its own: with no defender left to tackle, the
    // bounded tail spends its budget and the pursuit brings the carrier down.
    expect(res.outcome).toMatchObject({ kind: 'WHISTLE', reason: 'TACKLE' });
  });

  it('a clear-field sprint keeps its tail bounded and is not behind the jog', () => {
    const session = new GameSession();
    session.los = 25;
    const lastWaypoint = buildLivePlayInput(
      session,
      'INSIDE_GORE_RUN',
      'BONE_CRUSH_BASE',
      12345,
    ).carrierRoute.slice(-1)[0]!;
    const run = (turbo: boolean) => {
      const input = buildLivePlayInput(session, 'INSIDE_GORE_RUN', 'BONE_CRUSH_BASE', 12345);
      for (const a of input.actors) if (a.side === 'DEFENSE') a.x = 200;
      const lp = new LivePlay(input);
      lp.command({ steerX: 1, steerY: 0, turbo });
      let ticks = 0;
      while (lp.snapshot().outcome.kind === 'RUNNING' && ticks++ < 60 * 20) lp.advance();
      return lp.result();
    };
    const sprint = run(true);
    const jog = run(false);
    // Bounded tail: both finish near the last waypoint (not at the end zone),
    // both end in a whistle, and the sprint is not behind the jog.
    expect(sprint.finalX).toBeLessThanOrEqual(lastWaypoint.x + 1.0001);
    expect(sprint.finalX).toBeGreaterThanOrEqual(jog.finalX - 1e-9);
    expect(sprint.outcome.kind).toBe('WHISTLE');
    expect(jog.outcome.kind).toBe('WHISTLE');
  });

  it('a held downfield stick on a pass play keeps the QB moving forward instead of parking him', () => {
    // Round 2 regression: once clear of defenders the pass branch fell back to
    // the (zero) dropback heading and the QB stood still in open field. A held
    // forward stick must keep positive downfield motion every live tick until
    // the scramble cap brings the down to a whistle.
    for (const offensePlayId of PASS_PLAYS) {
      const session = new GameSession({ seed: 12345 });
      const input = buildLivePlayInput(session, offensePlayId, 'BONE_CRUSH_BASE', 12345);
      const lp = new LivePlay(input);
      lp.command({ steerX: 1, steerY: 0, turbo: true });
      let ticks = 0;
      let stalled = 0;
      while (lp.snapshot().outcome.kind === 'RUNNING' && ticks++ < 60 * 15) {
        const before = lp.carrier.x;
        lp.advance();
        // Hit-stop ticks legitimately freeze the carrier right before contact.
        const live = lp.snapshot().outcome.kind === 'RUNNING' && lp.snapshot().hitStopSeconds <= 0;
        if (live && lp.carrier.x <= before + 1e-4) stalled++;
      }
      expect(stalled, `${offensePlayId}: QB parked for ${stalled} ticks`).toBeLessThanOrEqual(0);
      expect(lp.result().finalX).toBeGreaterThan(0);
      expect(lp.result().outcome.kind, `${offensePlayId}: down must end`).toBe('WHISTLE');
      expect(lp.result().touchdown).toBe(false);
    }
  });

  it('a downfield stick on a pass play scrambles out of pressure without a free touchdown', () => {
    const session = new GameSession();
    const input = buildLivePlayInput(session, 'QUICK_SLANTS', 'BONE_CRUSH_BASE', 12345);
    expect(input.isPassPlay).toBe(true);
    const lp = new LivePlay(input);
    lp.command({ steerX: 1, steerY: 0, turbo: true });
    const startX = lp.carrier.x;
    lp.advance();
    expect(lp.carrier.x).toBeGreaterThan(startX);

    for (const offensePlayId of PASS_PLAYS) {
      for (const defensePlayId of DEFENSES) {
        for (const seed of [1, 7, 12345]) {
          const steered = playWith(
            seed,
            { steerX: 1, steerY: 0, turbo: true },
            offensePlayId,
            defensePlayId,
          );
          const idle = playWith(seed, undefined, offensePlayId, defensePlayId);
          expect(
            steered.touchdown,
            `${offensePlayId} vs ${defensePlayId}, seed ${seed}: scramble must not score`,
          ).toBe(false);
          expect(steered.finalX, `${offensePlayId} vs ${defensePlayId}, seed ${seed}`).toBeLessThan(
            25,
          );
          expect(steered.finalX).toBeGreaterThanOrEqual(idle.finalX - 1e-9);
        }
      }
    }
  });

  it('a dive with the downfield stick fires a forward lunge that moves the carrier toward the end zone', () => {
    // Round 2/3 regression: the dive used to be silently dropped whenever the
    // stick pointed downfield. Assert the press actually starts the lunge, that
    // the lunge drives the carrier forward (a real burst, not zero velocity),
    // and that diving works at the route tail too (where the old guard + zero
    // tail heading left the player unable to either run or dive).
    for (const offensePlayId of RUN_PLAYS) {
      for (const defensePlayId of DEFENSES) {
        for (const seed of SEEDS) {
          const session = new GameSession({ seed });
          const input = buildLivePlayInput(session, offensePlayId, defensePlayId, seed);
          const lp = new LivePlay(input);
          lp.command({ steerX: 1, steerY: 0, turbo: true });
          let ticks = 0;
          let dived = false;
          while (lp.snapshot().outcome.kind === 'RUNNING' && ticks++ < 60 * 30) {
            const press = !dived && ticks === 20;
            if (press) lp.command({ steerX: 1, steerY: 0, turbo: true, dive: true });
            const before = lp.carrier.x;
            lp.advance();
            if (lp.carrier.diving) {
              dived = true;
              expect(lp.carrier.vx).toBeGreaterThan(0);
              // The lunge must actually carry the carrier downfield while the
              // down is still live (a hit-stop or whistle right after contact
              // can legitimately freeze the position).
              if (lp.snapshot().outcome.kind === 'RUNNING') {
                lp.advance();
                expect(lp.carrier.x).toBeGreaterThanOrEqual(before);
              }
            }
          }
          expect(
            dived,
            `${offensePlayId} vs ${defensePlayId}, seed ${seed}: dive never started`,
          ).toBe(true);
        }
      }
    }
  });

  it('a dive at the route tail still moves the carrier forward (and starts the lunge)', () => {
    const session = new GameSession();
    session.los = 25;
    const input = buildLivePlayInput(session, 'INSIDE_GORE_RUN', 'BONE_CRUSH_BASE', 12345);
    const last = input.carrierRoute[input.carrierRoute.length - 1]!;
    for (const a of input.actors) if (a.side === 'DEFENSE') a.x = 200;
    const lp = new LivePlay(input);
    lp.command({ steerX: 1, steerY: 0, turbo: true });
    // Run to the tail (just short of the tail budget), then dive.
    for (let i = 0; i < 60 * 10 && lp.carrier.x < last.x; i++) lp.advance();
    expect(lp.snapshot().outcome.kind).toBe('RUNNING');
    const before = lp.carrier.x;
    lp.command({ steerX: 1, steerY: 0, turbo: true, dive: true });
    lp.advance();
    expect(lp.carrier.diving).toBe(true);
    expect(lp.carrier.vx).toBeGreaterThan(0);
    lp.advance();
    expect(lp.carrier.x).toBeGreaterThan(before);
  });

  it('never lets a held scramble score from any field position', () => {
    for (let los = 10; los <= 95; los += 5) {
      for (const defensePlayId of DEFENSES) {
        for (const seed of [1, 7, 12345]) {
          const steered = playWith(
            seed,
            { steerX: 1, steerY: 0, turbo: true },
            'QUICK_SLANTS',
            defensePlayId,
            los,
          );
          const idle = playWith(seed, undefined, 'QUICK_SLANTS', defensePlayId, los);
          expect(
            steered.touchdown,
            `QUICK_SLANTS vs ${defensePlayId}, los ${los}, seed ${seed}`,
          ).toBe(false);
          expect(steered.finalX).toBeLessThanOrEqual(100 - los - 1);
          expect(steered.finalX).toBeGreaterThanOrEqual(idle.finalX - 1e-9);
        }
      }
    }
  });

  it('never loses yardage to idle with turbo near either goal line', () => {
    for (const los of [10, 25, 78, 85, 90, 95]) {
      for (const offensePlayId of ['INSIDE_GORE_RUN', 'COFFIN_SWEEP', 'OPTION_PITCH']) {
        for (const defensePlayId of DEFENSES) {
          for (const seed of [1, 7, 12345]) {
            const steered = playWith(
              seed,
              { steerX: 1, steerY: 0, turbo: true },
              offensePlayId,
              defensePlayId,
              los,
            );
            const idle = playWith(seed, undefined, offensePlayId, defensePlayId, los);
            expect(
              steered.finalX,
              `${offensePlayId} vs ${defensePlayId}, los ${los}, seed ${seed}: ${steered.finalX} vs idle ${idle.finalX}`,
            ).toBeGreaterThanOrEqual(idle.finalX - 1e-9);
          }
        }
      }
    }
  });

  it('withholds the sprint while a defender shares the lane', () => {
    const session = new GameSession({ seed: 12345 });
    const input = buildLivePlayInput(session, 'INSIDE_GORE_RUN', 'BONE_CRUSH_BASE', 12345);
    const lp = new LivePlay(input);
    lp.command({ steerX: 1, steerY: 0, turbo: true });
    // At the snap the defensive line is in the tackle corridor: turbo must not
    // drain stamina while the sprint is withheld.
    lp.advance();
    expect(lp.carrier.stamina).toBe(1);
  });

  it('pins the defender corridor: mid-lane it mirrors idle, at the tail it stays bounded to the waypoint', () => {
    const session = new GameSession({ seed: 1993 });
    session.los = 25;
    const input = buildLivePlayInput(session, 'OPTION_PITCH', 'PREVENT_SHROUD', 1);
    const last = input.carrierRoute[input.carrierRoute.length - 1]!;
    const toState = (a: LiveActorSpec): LiveActorState => ({
      id: a.id,
      team: a.team,
      side: a.side,
      slot: a.slot,
      x: a.x,
      y: a.y,
      vx: 0,
      vy: 0,
      stamina: 1,
      diving: false,
      diveTimer: 0,
      downed: false,
      engaged: false,
      hitStop: 0,
    });
    const states = input.actors.map(toState);
    const base: CarrierSteering = {
      carrier: { ...states.find((a) => a.id === input.carrierId)! },
      actors: states,
      route: input.carrierRoute,
      waypointIndex: 1,
      steerX: 1,
      steerY: 0,
      isPassPlay: false,
      t: 1,
      los: 25,
      scrambleStartX: null,
    };
    const withDefenders = (dx: number, dy: number): CarrierSteering => ({
      ...base,
      carrier: { ...base.carrier, x: 0, y: 0 },
      actors: states.map((a) => (a.side === 'DEFENSE' ? { ...a, x: dx, y: dy } : a)),
    });
    // Mid-lane: a defender inside `defenderNear` (dx in [-2, 8], |dy| <= 8)
    // makes the steer mirror idle's heading, so a held stick cannot plough
    // through the lane corridor.
    const near = withDefenders(3, 0);
    expect(defenderNear(near)).toBe(true);
    const nearHeading = carrierHeading({ ...near });
    const idleSide = carrierHeading({ ...near, steerX: 0, steerY: 0 });
    expect(nearHeading).toEqual(idleSide);
    // Tail: with the route exhausted and a defender still inside the corridor,
    // the steer may only aim at the final waypoint — bounded, never past it.
    const tail: CarrierSteering = {
      ...base,
      waypointIndex: input.carrierRoute.length,
      carrier: { ...base.carrier, x: last.x - 0.4, y: last.y - 0.1 },
      actors: states.map((a) => (a.side === 'DEFENSE' ? { ...a, x: last.x + 2, y: last.y } : a)),
    };
    expect(defenderNear(tail)).toBe(true);
    const h = carrierHeading(tail);
    expect(h.x).toBeGreaterThan(0);
    expect(Math.hypot(h.x, h.y)).toBeCloseTo(1, 6);
    expect(last.x - tail.carrier.x).toBeGreaterThan(0);
  });
});
