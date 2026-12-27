/** The debug handle the scene exposes on window.__mlh for scripted tests/screenshots. */
import type { CameraFrame } from './camera';
import type { Vec } from '../sim/types';
import type { MatchResult, ScoreSnapshot } from './scoreboard';
import type { BenchResult } from './bench';

export interface HockeyDebugHandle {
  state(): {
    /** The dice this match was dealt; the same seed and orders replay the same match. */
    seed: number;
    phase: string;
    period: number;
    clock: number;
    clockText: string;
    score: { home: number; away: number };
    winner: string | null;
    endReason: string | null;
    puck: { x: number; y: number; state: string; carrier: string | null };
    puckScreen: Vec;
    /** The controlled skater and its screen position, plus any held steer target. */
    controlled: { id: string; x: number; y: number; screen: Vec; steer: Vec | null };
    /** Each local player's team and the skater they drive (two in a two-player match). */
    humans: Array<{ team: 'home' | 'away'; id: string; x: number; y: number }>;
    puckRadiusPx: number;
    frame: CameraFrame;
    frameMs: number[];
    paused: boolean;
  };
  /** Advance N sim ticks deterministically (for scripted screenshots/tests). */
  advance(ticks: number): void;
  /** Freeze or resume the match clock and puck (the pause screen owns this). */
  pause(on: boolean): void;
  isPaused(): boolean;
  /** Final scoreboard data for the results screen. */
  matchResult(): MatchResult;
  /** Force a shot from the controlled skater and render it. */
  demoShot(): void;
  /** Force a goal into the right net and render it. */
  demoGoal(): void;
  setReducedMotion(on: boolean): void;
  /** Run a scripted minute of sim ticks and report per-frame timings. */
  bench(ticks: number): BenchResult;
  /** Touch/mouse order, identical to what the page pads send. */
  press(order: 'pass' | 'shoot' | 'check' | 'turbo', down: boolean): void;
  /** Touch/mouse steering: screen pixels relative to the canvas, or null to release. */
  steer(target: Vec | null): void;
  cycleSkater(): void;
  /** Feed a keyboard code (for scripted tests without a real keyboard). */
  key(code: string, down: boolean): void;
  /** Current displayed score/clock. */
  score(): ScoreSnapshot;
  /** Drop collected rAF samples so a scripted minute measures only its own frames. */
  resetFrameStats(): void;
  /** Current goal-flash rectangle alpha (fill alpha and object alpha). */
  flashAlpha(): { fill: number; alpha: number };
  /** Advance visual effects only (no sim) for tests/screenshots. */
  advanceEffects(seconds: number): void;
}
