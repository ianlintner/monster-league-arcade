/**
 * Seeded headless balance batch for football.
 *
 * Runs full matches through the SAME production down-resolution code the live
 * scene uses: `cpuCallOffense` / `cpuDrivePass` / `bestReceiver` for the CPU
 * pass, the shared `buildDownForce` mapping for every whistle, `resolvePassAttempt`
 * + the shared tackle policy for in-flight passes, and `resolveKick` for special
 * teams. No Phaser, no DOM — only the presentation layer is omitted.
 *
 * Every match is deterministic for a given seed. `balanceBatch` reports CPU
 * points/game, CPU sack rate, and carnage-forfeit rate for each difficulty, plus
 * non-vacuity counters (both teams throwing, accepted CPU nasties) so a green
 * gate cannot hide a regression in live scoring or forfeits.
 */
import type { SnapOptions } from './GameSession';
import { GameSession } from './GameSession';
import type { TeamId } from './Roster';
import { getOffensePlay } from './Playbook';
import { buildLivePlayInput } from '../field/fieldMapper';
import { LivePlay } from '../field/LivePlay';
import { buildDownForce, resolvePassAttempt } from '../field/PlayOrchestrator';
import { meterValue, resolveKick } from '../field/KickMeter';
import { cpuCallOffense, cpuDrivePass, CPU_PASS_WINDOW_OPEN_S } from '../scenes/cpuOpponent';
import { DIFFICULTY_TUNING, type MatchDifficulty } from '../scenes/matchSetup';
import { baseTackleDamage } from './tacklePolicy';

export interface BatchArgs {
  /** Fixed RNG seeds; one full match per seed per difficulty. */
  seeds: number[];
  /** Short quarters keep the batch fast (default 90 s). */
  quarterSeconds?: number;
}

export interface DifficultyResult {
  difficulty: MatchDifficulty;
  games: number;
  cpuPointsPerGame: number;
  humanPointsPerGame: number;
  cpuScoredGames: number;
  /** Committed sacks / CPU offensive snaps. */
  sackRate: number;
  /** Matches ended by Forfeit by Carnage (either side), observed from the session. */
  forfeitRate: number;
  /** Matches that reached GAME_OVER without a forfeit, observed from the session. */
  finalWhistleRate: number;
  /** Downs whose live loop never reached a whistle — must stay at zero. */
  abortedDowns: number;
  cpuSnaps: number;
  cpuSacks: number;
  /** Throws launched by each side — both must be non-zero for a valid sample. */
  cpuThrows: number;
  humanThrows: number;
  /** Coach-chosen CPU nasties that the session actually accepted. */
  acceptedNasties: number;
}

export type BalanceBatch = Record<MatchDifficulty, DifficultyResult>;

const DT = 1 / 60;
const HUMAN_THROW_S = 1;

/** One deterministic match. Returns per-game stats used by `balanceBatch`. */
export function playHeadlessMatch(
  seed: number,
  difficulty: MatchDifficulty,
  quarterSeconds = 90,
  onPlay?: (info: {
    play: string;
    cpuOff: boolean;
    kind: string;
    yards: number;
    firstDown: boolean;
    touchdown: boolean;
  }) => void,
): {
  cpuScore: number;
  humanScore: number;
  cpuSnaps: number;
  cpuSacks: number;
  cpuThrows: number;
  humanThrows: number;
  acceptedNasties: number;
  forfeit: boolean;
  cpuForfeit: boolean;
  finalWhistle: boolean;
  abortedDowns: number;
} {
  const g = new GameSession({
    seed,
    difficulty,
    quarterSeconds,
    homeFaction: 'REAPERS',
    awayFaction: 'DEADSKINS',
  });
  g.coinToss('home');
  g.kickoff({ touchback: true });
  const cpu: TeamId = 'away';
  let cpuSnaps = 0;
  let cpuSacks = 0;
  let cpuThrows = 0;
  let humanThrows = 0;
  let acceptedNasties = 0;
  let abortedDowns = 0;
  let plays = 0;
  let guard = 0;

  while (g.phase !== 'GAME_OVER' && guard++ < 5000) {
    if (g.phase === 'KICKOFF') {
      g.kickoff({ touchback: true });
      continue;
    }
    if (g.phase === 'PLAY_OVER_BANNER') {
      g.dismissBanner();
      continue;
    }
    if (g.phase === 'QUARTER_END' || g.phase === 'HALFTIME') {
      g.advancePeriod();
      continue;
    }
    if (g.phase === 'EXTRA_POINT') {
      g.extraPoint('KICK');
      continue;
    }
    if (g.phase !== 'HUDDLE_PLAYCALL') break;

    const cpuOff = g.possession === cpu;
    let offensePlayId: string;
    if (cpuOff) {
      offensePlayId = cpuCallOffense(g, difficulty).offensePlayId;
      cpuSnaps++;
    } else {
      // The reported regression script: rotate A/C/B, throw after one second.
      offensePlayId = ['INSIDE_GORE_RUN', 'QUICK_SLANTS', 'COFFIN_SWEEP'][plays % 3]!;
      if (g.down >= 4) offensePlayId = 'PUNT';
    }
    const defensePlayId = 'BONE_CRUSH_BASE';
    g.selectPlays(offensePlayId, defensePlayId);

    // Arm the coach's nasty through the real `callNasty` path (charges, play
    // type and phase checks), exactly as the CPU pre-snap router does. We call
    // it AFTER selectPlays, so nasties are never rejected with NO_PLAY_SELECTED.
    if (cpuOff) {
      const decision = cpuCallOffense(g, difficulty);
      if (decision.nasty && g.callNasty(cpu, decision.nasty).ok) acceptedNasties++;
    }
    plays++;

    const play = getOffensePlay(offensePlayId);
    if (play.kind === 'PUNT' || play.kind === 'FIELD_GOAL') {
      // Use the same timer resolution as the live kick meter (0.45s hold) rather
      // than forcing fixed 42-yard punts / guaranteed field goals.
      const kick = resolveKick(meterValue(0.45), 100 - g.los, 60);
      g.snap({
        force:
          play.kind === 'PUNT'
            ? { puntYards: kick.puntYards }
            : { fieldGoalGood: kick.fieldGoalGood },
      });
      continue;
    }

    const input = buildLivePlayInput(
      g,
      offensePlayId,
      defensePlayId,
      0x9e3779b9 ^ seed ^ plays,
      DIFFICULTY_TUNING[difficulty].cpuPursuitMult,
    );
    const live = new LivePlay(input);
    const isPass = play.kind === 'PASS';

    // Mirror the live pass drivers: their clocks/flags, their receiver ranking,
    // and their beat. The CPU passes through `cpuDrivePass` with `bestReceiver`.
    const driver = {
      windowsOpen: false,
      passHoldMs: 0,
      cpuPassClock: 0,
      cpuPassAbandoned: false,
    };
    const targetPos = (t: 'A' | 'B' | 'C') => {
      const r = receiverFor(live, t, g.possession);
      return r ? { id: r.id, x: r.x, y: r.y } : undefined;
    };
    let landing: SnapOptions | null = null;
    let committed = false;
    const launchPass = (target: 'A' | 'B' | 'C'): void => {
      const qb = live.snapshot().actors.find((a) => a.id === live.carrier.id);
      const receiver = receiverFor(live, target, g.possession);
      if (!qb || !receiver) return;
      // Mirror commitPass's established-contact guard.
      if (live.isHitStopActive() || live.snapshot().outcome.kind === 'WHISTLE') return;
      const defs = live
        .snapshot()
        .actors.filter((a) => a.side === 'DEFENSE')
        .map((d) => ({ id: d.id, x: d.x, y: d.y }));
      const attempt = resolvePassAttempt(
        {
          fromX: qb.x,
          fromY: qb.y,
          toX: receiver.x,
          toY: receiver.y,
          holdMs: driver.passHoldMs,
          defenders: defs,
        },
        target,
      );
      // Shared tackle policy for a clean catch (matchSim does the same).
      if (attempt.force?.complete) attempt.force.tackleDamage = baseTackleDamage(difficulty);
      landing = attempt;
      if (cpuOff) cpuThrows++;
      else humanThrows++;
    };
    const commitDown = (aborted: boolean): void => {
      let res: ReturnType<GameSession['snap']>;
      if (landing && !aborted) {
        res = g.snap(landing);
      } else {
        const r = live.result();
        const force = buildDownForce({
          finalX: r.finalX,
          outOfBounds: r.outOfBounds,
          tackler: r.tackler,
          reason: r.outcome.kind === 'WHISTLE' ? r.outcome.reason : null,
          isPassPlay: isPass,
          difficulty,
        });
        if (aborted) {
          force.yards = 0;
          force.outOfBounds = true;
          delete force.tackleDamage;
          delete force.sacked;
        }
        res = g.snap({ force } as Parameters<GameSession['snap']>[0]);
      }
      committed = true;
      if (aborted) abortedDowns++;
      if (cpuOff && res.kind === 'SACK') cpuSacks++;
      onPlay?.({
        play: offensePlayId,
        cpuOff,
        kind: res.kind,
        yards: res.yards,
        firstDown: res.firstDown,
        touchdown: res.touchdown,
      });
    };

    // A down that never whistles must never be silently skipped: that would
    // leave GameSession stuck in HUDDLE_PLAYCALL and make every downstream
    // metric (sacks, forfeits, final whistle) meaningless.
    for (let step = 0; step < 900; step++) {
      const decided = live.isHitStopActive() || live.snapshot().outcome.kind === 'WHISTLE';
      if (isPass && !landing && !decided) {
        const qb = live.snapshot().actors.find((a) => a.id === live.carrier.id);
        if (qb && qb.x > 0) {
          // Both production drivers abandon a scrambled pass for good.
          driver.windowsOpen = false;
          driver.cpuPassAbandoned = true;
        } else if (!decided) {
          if (cpuOff) {
            cpuDrivePass(driver, DT, qb?.x ?? 0, targetPos, (t) => launchPass(t), live, difficulty);
          } else {
            // Human regression script: hold A/C/B, throw after one second.
            driver.cpuPassClock += DT;
            if (driver.cpuPassClock >= CPU_PASS_WINDOW_OPEN_S) {
              driver.windowsOpen = true;
              driver.passHoldMs = Math.round(driver.cpuPassClock * 1000);
            }
            if (driver.cpuPassClock >= HUMAN_THROW_S) {
              launchPass('C');
              driver.cpuPassClock = 0;
            }
          }
        }
      }
      const shortYardage = cpuOff && !isPass && g.yardsToGo <= 2;
      live.command({
        steerX: cpuOff && !isPass ? 1 : !cpuOff && !isPass ? 1 : 0,
        steerY: 0,
        dive: shortYardage || (!cpuOff && !isPass && g.yardsToGo <= 2),
        turbo: shortYardage || (!cpuOff && !isPass),
        defenderSteerX: 0,
        defenderSteerY: 0,
      });
      const outcome = live.advance();
      if (outcome.kind === 'WHISTLE' || landing) {
        commitDown(false);
        break;
      }
    }
    if (!committed) commitDown(true);
  }

  return {
    cpuScore: g.score.away,
    humanScore: g.score.home,
    cpuSnaps,
    cpuSacks,
    cpuThrows,
    humanThrows,
    acceptedNasties,
    forfeit: g.endReason === 'FORFEIT_BY_CARNAGE',
    cpuForfeit: g.forfeitLoser === cpu,
    finalWhistle: g.phase === 'GAME_OVER' && g.endReason !== 'FORFEIT_BY_CARNAGE',
    abortedDowns,
  };
}

/** Receiver id for a target letter on a given possession (production mapping). */
function receiverFor(live: LivePlay, t: 'A' | 'B' | 'C', team: TeamId) {
  const slot = { A: 'WR/TE', B: 'RB2/WR', C: 'RB1' }[t];
  return live.snapshot().actors.find((a) => a.id === `${team}-${slot}`);
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/** Run one seeded match batch per difficulty. */
export function balanceBatch({ seeds, quarterSeconds = 90 }: BatchArgs): BalanceBatch {
  const out = {} as BalanceBatch;
  for (const difficulty of ['easy', 'normal', 'nasty'] as const) {
    let cpuPts = 0;
    let humanPts = 0;
    let scored = 0;
    let sacks = 0;
    let snaps = 0;
    let cpuThrows = 0;
    let humanThrows = 0;
    let acceptedNasties = 0;
    let forfeits = 0;
    let finalWhistles = 0;
    let abortedDowns = 0;
    for (const seed of seeds) {
      const r = playHeadlessMatch(seed, difficulty, quarterSeconds);
      cpuPts += r.cpuScore;
      humanPts += r.humanScore;
      if (r.cpuScore > 0) scored++;
      sacks += r.cpuSacks;
      snaps += r.cpuSnaps;
      cpuThrows += r.cpuThrows;
      humanThrows += r.humanThrows;
      acceptedNasties += r.acceptedNasties;
      if (r.forfeit) forfeits++;
      if (r.finalWhistle) finalWhistles++;
      abortedDowns += r.abortedDowns;
    }
    out[difficulty] = {
      difficulty,
      games: seeds.length,
      cpuPointsPerGame: round(cpuPts / seeds.length),
      humanPointsPerGame: round(humanPts / seeds.length),
      cpuScoredGames: scored,
      sackRate: snaps ? round(sacks / snaps) : 0,
      forfeitRate: round(forfeits / seeds.length),
      finalWhistleRate: round(finalWhistles / seeds.length),
      abortedDowns,
      cpuSnaps: snaps,
      cpuSacks: sacks,
      cpuThrows,
      humanThrows,
      acceptedNasties,
    };
  }
  return out;
}
