/**
 * Headless seeded balance batch for football.
 *
 * Runs full matches with the same pure pieces the live scene uses: GameSession
 * (rules + roster/casualties), LivePlay (field actors / tackles), the CPU coach
 * adapter, and the field PlayOrchestrator (pass + scramble commit). No Phaser,
 * no DOM. The human offense follows the regression script from the bug report:
 * rotate A / C / B and throw after a one-second hold; the CPU offense follows
 * its real adapter and pass beat.
 *
 * Every match is deterministic for a given seed. `balanceBatch` reports CPU
 * points/game, CPU sack rate, and carnage-forfeit rate for each difficulty so
 * balance changes can be checked with a fixed, reproducible sample.
 */
import type { SnapOptions } from './GameSession';
import { GameSession } from './GameSession';
import type { TeamId } from './Roster';
import { getOffensePlay } from './Playbook';
import { buildLivePlayInput } from '../field/fieldMapper';
import { LivePlay } from '../field/LivePlay';
import { resolvePassAttempt, resolveScrambleOutcome } from '../field/PlayOrchestrator';
import { cpuCallOffense, CPU_PASS_WINDOW_OPEN_S, CPU_THROW_BEAT } from '../scenes/cpuOpponent';
import { DIFFICULTY_TUNING, type MatchDifficulty } from '../scenes/matchSetup';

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
}

export type BalanceBatch = Record<MatchDifficulty, DifficultyResult>;

const DT = 1 / 60;
const HUMAN_THROW_S = 1;
const HOLD_MS_PER_SECOND = 1000;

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
  forfeit: boolean;
  cpuForfeit: boolean;
  finalWhistle: boolean;
  abortedDowns: number;
} {
  const g = new GameSession({
    seed,
    quarterSeconds,
    homeFaction: 'REAPERS',
    awayFaction: 'DEADSKINS',
  });
  g.coinToss('home');
  g.kickoff({ touchback: true });
  const cpu: TeamId = 'away';
  let cpuSnaps = 0;
  let cpuSacks = 0;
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
      const decision = cpuCallOffense(g, difficulty);
      offensePlayId = decision.offensePlayId;
      if (decision.nasty && g.charges.remaining(cpu, g.half).includes(decision.nasty)) {
        g.callNasty(cpu, decision.nasty);
      }
      cpuSnaps++;
    } else {
      // The reported regression script: rotate A/C/B, throw after one second.
      offensePlayId = ['INSIDE_GORE_RUN', 'QUICK_SLANTS', 'COFFIN_SWEEP'][plays % 3]!;
      if (g.down >= 4) offensePlayId = 'PUNT';
    }
    const defensePlayId = 'BONE_CRUSH_BASE';
    g.selectPlays(offensePlayId, defensePlayId);
    plays++;

    const play = getOffensePlay(offensePlayId);
    if (play.kind === 'PUNT' || play.kind === 'FIELD_GOAL') {
      g.snap({
        force: play.kind === 'PUNT' ? { puntYards: 42 } : { fieldGoalGood: true },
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
    const throwBeat = cpuOff ? CPU_THROW_BEAT[difficulty] : HUMAN_THROW_S;

    let passClock = 0;
    let windowsOpen = false;
    let holdMs = 0;
    let thrown = false;
    let landing: SnapOptions | null = null;
    let abandoned = false;

    // A down that never whistles must never be silently skipped: that would
    // leave GameSession stuck in HUDDLE_PLAYCALL and make every downstream
    // metric (sacks, forfeits, final whistle) meaningless. `commitDown` is
    // called on a whistle/landing, or with `aborted=true` if the step budget
    // expires; aborted downs are counted so the regression test fails loudly.
    let committed = false;
    const commitDown = (aborted: boolean): void => {
      let res: ReturnType<GameSession['snap']>;
      if (landing && !aborted) {
        res = g.snap(landing);
      } else {
        const r = live.result();
        const force: Record<string, unknown> = {
          yards: aborted ? 0 : r.finalX,
          outOfBounds: aborted ? true : r.outOfBounds,
        };
        if (r.tackler && !aborted)
          force.tackleDamage = difficulty === 'easy' ? 5 : difficulty === 'normal' ? 6 : 10;
        if (isPass && !aborted) {
          const scramble = resolveScrambleOutcome({
            finalX: r.finalX,
            outOfBounds: r.outOfBounds,
            outcome: r.outcome as Parameters<typeof resolveScrambleOutcome>[0]['outcome'],
          });
          if (scramble.sacked) force.sacked = true;
          if (scramble.qbRun) force.qbRun = true;
          force.yards = scramble.yards;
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

    for (let step = 0; step < 900; step++) {
      const qb = live.snapshot().actors.find((a) => a.id === live.carrier.id);
      if (isPass && !thrown && qb) {
        if (qb.x > 0) {
          // Mirrors cpuDrivePass's scramble latch / human forward-pass guard.
          windowsOpen = false;
          abandoned = true;
        } else if (!abandoned) {
          passClock += DT;
          if (!windowsOpen && passClock >= CPU_PASS_WINDOW_OPEN_S) {
            windowsOpen = true;
            holdMs = 0;
          }
          // Same hold-time accumulation as cpuDrivePass / humanPassInput.
          if (windowsOpen) holdMs = Math.round(passClock * HOLD_MS_PER_SECOND);
          if (windowsOpen && passClock >= throwBeat) {
            const target = cpuOff ? bestReceiver(live) : 'C';
            const receiver = receiverFor(live, target);
            if (qb && receiver) {
              const defs = live
                .snapshot()
                .actors.filter((a) => a.side === 'DEFENSE')
                .map((d) => ({ id: d.id, x: d.x, y: d.y }));
              landing = resolvePassAttempt(
                {
                  fromX: qb.x,
                  fromY: qb.y,
                  toX: receiver.x,
                  toY: receiver.y,
                  holdMs,
                  defenders: defs,
                },
                target,
              );
              thrown = true;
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
      if (outcome.kind === 'WHISTLE' || (thrown && landing)) {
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
    forfeit: g.endReason === 'FORFEIT_BY_CARNAGE',
    cpuForfeit: g.forfeitLoser === cpu,
    finalWhistle: g.phase === 'GAME_OVER' && g.endReason !== 'FORFEIT_BY_CARNAGE',
    abortedDowns,
  };
}

function receiverFor(live: LivePlay, t: 'A' | 'B' | 'C') {
  const slot = { A: 'WR/TE', B: 'RB2/WR', C: 'RB1' }[t];
  return live.snapshot().actors.find((a) => a.id === `away-${slot}`);
}

function bestReceiver(live: LivePlay): 'A' | 'B' | 'C' {
  const defs = live.snapshot().actors.filter((a) => a.side === 'DEFENSE');
  let best: { t: 'A' | 'B' | 'C'; gap: number } = { t: 'A', gap: -Infinity };
  for (const t of ['A', 'B', 'C'] as const) {
    const r = receiverFor(live, t);
    if (!r) continue;
    const gap = Math.min(...defs.map((d) => Math.hypot(d.x - r.x, d.y - r.y)), 999);
    if (gap > best.gap) best = { t, gap };
  }
  return best.t;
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
    };
  }
  return out;
}
