/**
 * RinkScene — the playable hockey scene. Draws the code-only rink, drives the
 * merged pure sim at a fixed 60 Hz, and renders the four existing faction
 * sprite sheets for every skater and goalie. Input is keyboard + pointer +
 * touch: one human skater is selected at a time (the one with the puck, or the
 * nearest to it), with arrows/WASD to skate, Space to shoot, E to pass,
 * Shift to check and Tab to cycle skaters.
 */
import * as Phaser from 'phaser';
import { assetUrl } from '@monster-league/shared-core';
import type { FactionId } from '@monster-league/shared-core';
import { createMatch, step } from '../sim/sim';
import { awardGoal, shoot } from '../sim/actions';
import { RINK, TICK } from '../sim/types';
import type { InputFrame, MatchConfig, MatchState, SimEvent, Skater, Vec } from '../sim/types';
import { cameraForPuck, easeCamera, puckScreenRadius, VIEW, worldToScreen } from './camera';
import type { CameraFrame } from './camera';
import { drawRink } from './rinkArt';
import { HockeyEffects } from './hockeyEffects';
import { HockeyAudio } from './hockeyAudio';
import { runBench } from './bench';
import type { HockeyAudioSink } from './hockeyAudio';

const SHEETS: Record<FactionId, string> = {
  reapers: 'boneyard_reapers',
  deadskins: 'rotting_deadskins',
  nightstalkers: 'transylvania_nightstalkers',
  ghouls: 'salem_bayou_ghouls',
};
const CELL = 48;
const COLS = 6;
/** Player marker + puck-carrier ring sizes in logical canvas pixels. */
export const PUCK_RADIUS_LOGICAL = 9;

export interface HockeySceneOptions {
  config?: Partial<MatchConfig>;
  audioSink?: HockeyAudioSink | null;
  onScore?: (home: number, away: number, period: number, clock: number) => void;
  reducedMotion?: () => boolean;
}

export interface HockeyDebugHandle {
  state(): {
    phase: string;
    period: number;
    clock: number;
    score: { home: number; away: number };
    puck: { x: number; y: number; state: string; carrier: string | null };
    puckScreen: Vec;
    puckRadiusPx: number;
    frame: CameraFrame;
    events: SimEvent[];
    frameMs: number[];
  };
  /** Advance N sim ticks deterministically (for scripted screenshots/tests). */
  advance(ticks: number): void;
  /** Force the next shot event to fire on the following tick. */
  demoShot(): void;
  /** Force a goal by placing the puck inside the right net. */
  demoGoal(): void;
  setReducedMotion(on: boolean): void;
  /** Run a scripted minute of sim ticks and report per-frame timings. */
  bench(ticks: number): {
    frames: number;
    avgMs: number;
    p95Ms: number;
    maxMs: number;
    totalMs: number;
  };
}

export class RinkScene extends Phaser.Scene {
  private match!: MatchState;
  private options: HockeySceneOptions;
  private rinkGfx!: Phaser.GameObjects.Graphics;
  private actors = new Map<
    string,
    { img: Phaser.GameObjects.Image; marker: Phaser.GameObjects.Arc; ring: Phaser.GameObjects.Arc }
  >();
  private puckDot!: Phaser.GameObjects.Arc;
  private carrierRing!: Phaser.GameObjects.Arc;
  private effects!: HockeyEffects;
  private audio!: HockeyAudio;
  private cameraFrame: CameraFrame;
  private accumulator = 0;
  private held = new Set<string>();
  private frameTimes: number[] = [];
  private lastFrameAt = 0;
  private reduced = false;
  private debug?: HockeyDebugHandle;
  private demoShotPending = false;
  private demoGoalPending = false;
  private hud!: Phaser.GameObjects.Text;
  private banner!: Phaser.GameObjects.Text;

  constructor(options: HockeySceneOptions = {}) {
    super('frozen-crypt-rink');
    this.options = options;
    this.cameraFrame = cameraForPuck({ x: 0, y: 0 });
  }

  create(): void {
    this.match = createMatch(this.options.config);
    this.reduced = this.options.reducedMotion?.() ?? false;

    this.load.once('complete', () => this.build());
    for (const sheet of Object.values(SHEETS)) {
      const frame = { frameWidth: CELL, frameHeight: CELL };
      this.load.spritesheet(sheet, assetUrl(`assets/sprites/${sheet}.png`), frame);
      this.load.spritesheet(`${sheet}-away`, assetUrl(`assets/sprites/${sheet}-away.png`), frame);
    }
    this.load.start();

    const keys = this.input.keyboard;
    if (keys) {
      keys.on('keydown', (e: KeyboardEvent) => {
        this.held.add(e.code);
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code))
          e.preventDefault();
        if (e.code === 'Space') this.demoShotPending = true;
        if (e.code === 'KeyE') this.passPending = true;
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.checkPending = true;
        if (e.code === 'Tab') this.cycleSkater();
      });
      keys.on('keyup', (e: KeyboardEvent) => this.held.delete(e.code));
    }
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.touchTarget = { x: p.x, y: p.y };
      this.pointerShoot = true;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.isDown) this.touchTarget = { x: p.x, y: p.y };
    });
  }

  private passPending = false;
  private checkPending = false;
  private touchTarget: Vec | null = null;
  private pointerShoot = false;
  private selectedRole = 0;

  private build(): void {
    this.rinkGfx = this.add.graphics().setDepth(0);
    this.effects = new HockeyEffects(this, VIEW.width, VIEW.height, {
      reducedMotion: this.reduced,
    });
    this.audio = new HockeyAudio(this.options.audioSink ?? null);

    for (const p of this.match.players) {
      const sheet = this.sheetFor(p);
      const img = this.add.image(-100, -100, sheet, 0).setDepth(p.role === 3 ? 6 : 5);
      const marker = this.add.circle(-100, -100, 4, 0xffd36b, 0).setDepth(9);
      const ring = this.add.circle(-100, -100, 11, 0x6df2c1, 0).setDepth(8);
      this.actors.set(p.id, { img, marker, ring });
    }
    this.carrierRing = this.add.circle(-100, -100, 12, 0xffd36b, 0).setDepth(10);
    this.puckDot = this.add.circle(-100, -100, PUCK_RADIUS_LOGICAL, 0xffe6a0, 1).setDepth(14);
    this.puckDot.setStrokeStyle(2, 0x2a1a0c, 1);

    this.hud = this.add
      .text(14, 12, '', {
        fontFamily: 'monospace',
        fontSize: '20px',
        color: '#d8e9f2',
        backgroundColor: '#0b1119cc',
        padding: { x: 8, y: 4 },
      })
      .setDepth(20);
    this.banner = this.add
      .text(VIEW.width / 2, VIEW.height * 0.3, '', {
        fontFamily: 'monospace',
        fontSize: '40px',
        color: '#ffd36b',
        align: 'center',
        stroke: '#1a0d10',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(21);

    // Phaser's FIT scale keeps the 16:9 logical view readable on any phone.
    this.scale.setGameSize(VIEW.width, VIEW.height);

    this.debug = {
      state: () => ({
        phase: this.match.phase,
        period: this.match.period,
        clock: this.match.clock,
        score: { ...this.match.stats.goals },
        puck: {
          x: this.match.puck.x,
          y: this.match.puck.y,
          state: this.match.puck.state,
          carrier: this.match.puck.carrier,
        },
        puckScreen: { ...this.puckScreen() },
        puckRadiusPx: this.puckDot.radius * this.scaleFactor(),
        frame: { ...this.cameraFrame },
        events: [...this.match.events],
        frameMs: [...this.frameTimes],
      }),
      advance: (ticks: number) => {
        for (let i = 0; i < ticks; i++) this.tickSim();
        this.render(0);
      },
      demoShot: () => {
        // Skip face-off delay and launch a real shot for deterministic screenshots.
        if (this.match.phase !== 'PLAY') {
          this.match.phase = 'PLAY';
          this.match.phaseDelay = 0;
        }
        const shooter = this.controlledSkater();
        shooter.x = 40;
        shooter.y = 0;
        shoot(this.match, shooter, true);
        this.match.puck.shotActive = true;
        const ps = this.puckScreen();
        for (let i = 0; i < 6; i++)
          this.effects.updateTrail({ x: ps.x - (6 - i) * 18, y: ps.y }, true, 0.03);
        this.onEvent(this.match.events[this.match.events.length - 1]!);
        this.render(0);
      },
      demoGoal: () => {
        // A scripted goal bypasses stoppages so screenshots are deterministic.
        this.match.phase = 'PLAY';
        this.match.phaseDelay = 0;
        awardGoal(this.match, this.humanTeam());
        this.onEvent(this.match.events[this.match.events.length - 1]!);
        this.render(0);
      },
      setReducedMotion: (on: boolean) => {
        this.reduced = on;
        this.effects.setReducedMotion(on);
      },
      bench: (ticks: number) => {
        const id = this.controlledSkater().id;
        return runBench<InputFrame>(
          ticks,
          () => ({ move: {}, pass: [], shoot: [], check: [], turbo: [] }),
          (frame, i) => {
            const on = (n: number) => (i % n === 0 ? [id] : []);
            Object.assign(frame, {
              move: { [id]: { x: i % 120 < 60 ? 1 : -1, y: i % 90 < 45 ? 0.5 : -0.5 } },
              pass: on(47),
              shoot: on(71),
              check: on(83),
              turbo: i % 200 < 30 ? [id] : [],
            });
            this.stepSim(1 / 60, frame);
          },
          () => this.render(1 / 60),
        );
      },
    };
    (window as unknown as { __mlh?: HockeyDebugHandle }).__mlh = this.debug;
    this.render(0);
  }

  private scaleFactor(): number {
    const canvas = this.game.canvas;
    return canvas ? canvas.clientWidth / VIEW.width : 1;
  }

  private sheetFor(p: Skater): string {
    const faction: FactionId =
      p.team === 'home' ? this.match.cfg.homeFaction : this.match.cfg.awayFaction;
    const sheet = SHEETS[faction];
    return p.team === 'home' ? sheet : `${sheet}-away`;
  }

  private humanTeam(): 'home' | 'away' {
    return this.match.cfg.humans.includes('away') ? 'away' : 'home';
  }

  private controlledSkater(): Skater {
    const team = this.humanTeam();
    const mates = this.match.players.filter(
      (p) => p.team === team && p.role < 3 && p.penaltyBox <= 0,
    );
    const carrier = this.match.puck.carrier
      ? this.match.players.find((p) => p.id === this.match.puck.carrier && p.team === team)
      : undefined;
    return (
      (carrier && carrier.role < 3 ? carrier : undefined) ??
      mates[this.selectedRole % mates.length] ??
      mates[0] ??
      this.match.players[0]!
    );
  }

  private cycleSkater(): void {
    const team = this.humanTeam();
    const mates = this.match.players.filter(
      (p) => p.team === team && p.role < 3 && p.penaltyBox <= 0,
    );
    if (mates.length) this.selectedRole = (this.selectedRole + 1) % mates.length;
  }

  private inputFrame(): InputFrame {
    const ctrl = this.controlledSkater();
    const move = this.readMove();
    const frame: InputFrame = {
      move: { [ctrl.id]: move },
      pass: [],
      shoot: [],
      check: [],
      turbo: [],
    };
    const turbo = this.held.has('ShiftLeft') || this.held.has('ShiftRight');
    if (this.passPending) {
      frame.pass?.push(ctrl.id);
      this.passPending = false;
    }
    if (this.demoShotPending || this.pointerShoot || this.held.has('Space')) {
      frame.shoot?.push(ctrl.id);
      this.demoShotPending = false;
      this.pointerShoot = false;
    }
    if (this.checkPending) {
      frame.check?.push(ctrl.id);
      this.checkPending = false;
    }
    if (turbo) frame.turbo?.push(ctrl.id);
    return frame;
  }

  private readMove(): Vec {
    const k = this.held;
    let x = 0;
    let y = 0;
    if (k.has('ArrowLeft') || k.has('KeyA')) x -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) x += 1;
    if (k.has('ArrowUp') || k.has('KeyW')) y -= 1;
    if (k.has('ArrowDown') || k.has('KeyS')) y += 1;
    if (this.touchTarget) {
      const ctrl = this.controlledSkater();
      const p = worldToScreen(ctrl, this.cameraFrame);
      const dx = this.touchTarget.x - p.x;
      const dy = this.touchTarget.y - p.y;
      const mag = Math.hypot(dx, dy);
      if (mag > 8) {
        x = dx / mag;
        y = dy / mag;
      }
    }
    const mag = Math.hypot(x, y);
    return mag > 1 ? { x: x / mag, y: y / mag } : { x, y };
  }

  /** Advance one fixed sim tick with an explicit input frame (also used by bench). */
  private stepSim(_dt: number, frame: InputFrame): void {
    const before = this.match.events.length;
    step(this.match, frame);
    for (let i = before; i < this.match.events.length; i++) this.onEvent(this.match.events[i]!);
    const ctrl = this.controlledSkater();
    this.audio.skate(Math.hypot(ctrl.vx, ctrl.vy));
  }

  private tickSim(): void {
    if (this.demoGoalPending && this.match.phase === 'PLAY') {
      awardGoal(this.match, this.humanTeam());
      this.demoGoalPending = false;
    }
    this.stepSim(1 / 60, this.inputFrame());
    if (
      this.match.phase === 'GOAL' ||
      this.match.phase === 'PERIOD_END' ||
      this.match.phase === 'MATCH_END'
    )
      this.options.onScore?.(
        this.match.stats.goals.home,
        this.match.stats.goals.away,
        this.match.period,
        this.match.clock,
      );
  }

  private onEvent(e: SimEvent): void {
    this.audio.play(e);
    const puck = this.puckScreen();
    const goal = worldToScreen(
      { x: e.team === 'home' ? RINK.length / 2 : -RINK.length / 2, y: 0 },
      this.cameraFrame,
    );
    this.effects.onEvent(e, puck, goal);
    if (e.kind === 'goal') this.effects.goalFlash();
  }

  private puckScreen(): Vec {
    return worldToScreen(this.match.puck, this.cameraFrame);
  }

  override update(_time: number, delta: number): void {
    if (!this.match || !this.rinkGfx) return;
    const now = performance.now();
    if (this.lastFrameAt) {
      this.frameTimes.push(now - this.lastFrameAt);
      if (this.frameTimes.length > 600) this.frameTimes.shift();
    }
    this.lastFrameAt = now;

    this.accumulator += Math.min(delta, 100) / 1000;
    let guard = 0;
    while (this.accumulator >= TICK && guard++ < 6) {
      this.tickSim();
      this.accumulator -= TICK;
    }
    this.render(Math.min(delta, 100) / 1000);
  }

  private render(dt: number): void {
    this.cameraFrame = easeCamera(this.cameraFrame, cameraForPuck(this.match.puck), dt);
    drawRink(
      this.rinkGfx,
      this.cameraFrame,
      { reducedMotion: this.reduced },
      VIEW.width,
      VIEW.height,
    );

    // Skaters and goalies from the four existing sprite sheets.
    const frameIdx = Math.floor(this.match.time * 8) % 6;
    for (const p of this.match.players) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      const s = worldToScreen(p, this.cameraFrame);
      const scale = (VIEW.width / this.cameraFrame.viewWidth) * 0.32;
      a.img.setPosition(s.x, s.y).setScale(scale);
      a.img.setFrame(
        p.role === 3 ? 0 : Math.hypot(p.vx, p.vy) > 0.2 ? 1 * COLS + frameIdx : frameIdx,
      );
      a.img.setFlipX(p.vx < 0);
      const ctrl = this.controlledSkater();
      a.marker.setPosition(s.x, s.y - 20 * scale);
      a.marker.setRadius(Math.max(2, 3.5 * scale));
      a.marker.setFillStyle(0xffd36b, p.id === ctrl.id ? 1 : 0);
      a.ring.setPosition(s.x, s.y);
      a.ring.setRadius(Math.max(4, 12 * scale));
      a.ring.setStrokeStyle(Math.max(1, 1.5 * scale), 0x6df2c1, p.id === ctrl.id ? 0.95 : 0);
    }

    // Puck: always drawn last and always findable.
    const ps = this.puckScreen();
    const r = puckScreenRadius(this.cameraFrame);
    const drawR = Math.max(PUCK_RADIUS_LOGICAL, r);
    this.puckDot.setPosition(ps.x, ps.y).setRadius(drawR);
    const carrier = this.match.puck.carrier
      ? this.match.players.find((p) => p.id === this.match.puck.carrier)
      : undefined;
    // Always ring the puck: at phone scale the dot alone is only a few screen
    // pixels, so the contrast ring is what keeps it findable in every frame.
    this.carrierRing.setPosition(ps.x, ps.y).setRadius(drawR + 5);
    this.carrierRing.setStrokeStyle(2, carrier ? 0xff7a3c : 0x6df2c1, carrier ? 0.9 : 0.75);

    this.effects.updateTrail(ps, this.match.puck.shotActive, dt);
    this.effects.update(dt);

    const h = this.match.stats.goals;
    this.hud.setText(
      `P${this.match.period}  ${this.formatClock()}   ${h.home} - ${h.away}   ${this.match.phase}`,
    );
    this.banner.setText(this.bannerText());
  }

  private formatClock(): string {
    const s = Math.max(0, Math.ceil(this.match.clock));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  private bannerText(): string {
    switch (this.match.phase) {
      case 'FACEOFF':
        return 'FACE-OFF';
      case 'GOAL':
        return 'GOAL!';
      case 'PENALTY':
        return 'PENALTY — CARNAGE!';
      case 'PERIOD_END':
        return `END OF PERIOD ${this.match.period}`;
      case 'MATCH_END':
        return `FINAL  ${this.match.stats.goals.home} - ${this.match.stats.goals.away}`;
      default:
        return '';
    }
  }
}

/** Boot the playable rink. Kept synchronous so the caller can hold the game. */
export function bootHockey(parent: HTMLElement, options: HockeySceneOptions = {}): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.CANVAS,
    parent,
    width: VIEW.width,
    height: VIEW.height,
    backgroundColor: '#070a10',
    pixelArt: true,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: VIEW.width,
      height: VIEW.height,
    },
    render: { antialias: false, roundPixels: true },
    scene: new RinkScene(options),
  });
}

/** Pure helpers re-exported for tests and callers. */
export { cameraForPuck, worldToScreen, puckScreenRadius, drawRink };
