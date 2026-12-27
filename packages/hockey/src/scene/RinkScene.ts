/* eslint-disable max-lines -- one Phaser scene owns sim, render, input and the scripted debug seam by design. */
/**
 * RinkScene — the playable hockey scene. Draws the code-only rink, drives the
 * merged pure sim at a fixed 60 Hz, and renders the four existing faction
 * sprite sheets for every skater and goalie.
 *
 * Input is keyboard + pointer + touch: see `inputModel.ts` for the pure state
 * and `rinkInputWiring.ts` for the page wiring. Gameplay keys apply only while
 * the rink slot owns focus and never when the event came from an interactive
 * control, so Tab, Space on a button and the mute/CRT/hub controls keep their
 * native behaviour. Held keys clear on blur; a pointer steers only while it is
 * held; the page's touch pads send the same orders through the debug handle.
 */
import * as Phaser from 'phaser';
import { assetUrl, InputManager } from '@monster-league/shared-core';
import type { FactionId } from '@monster-league/shared-core';
import { createMatch, step } from '../sim/sim';
import { awardGoal, shoot } from '../sim/actions';
import { TICK } from '../sim/types';
import type { InputFrame, MatchConfig, MatchState, SimEvent, Skater, Vec } from '../sim/types';
import { cameraForPuck, easeCamera, puckScreenRadius, VIEW, worldToScreen } from './camera';
import type { CameraFrame } from './camera';
import { drawRink, goalXFor, HUD_FONT } from './rinkArt';
import { HockeyEffects } from './hockeyEffects';
import { HockeyAudio } from './hockeyAudio';
import type { HockeyAudioSink } from './hockeyAudio';
import { runBench } from './bench';
import { clearHeld, emptyHumanInput, moveVector, applyHumanKey, ownsRinkKey } from './inputModel';
import type { HumanInputState } from './inputModel';
import { wireRinkInput } from './rinkInputWiring';
import type { RinkKeyWiring } from './rinkInputWiring';
import { FrameRecorder } from './frameRecorder';
import { bannerText, formatClock, scoreKey, scoreSnapshot } from './scoreboard';
import type { ScoreSnapshot } from './scoreboard';
import type { HockeyDebugHandle } from './debugHandle';
export type { HockeyDebugHandle };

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
  /** Called whenever the displayed score, clock, period or phase changes. */
  onScore?: (score: ScoreSnapshot) => void;
  reducedMotion?: () => boolean;
  /** Fired once when the clock and any shootout have settled. */
  onMatchEnd?: (result: {
    home: number;
    away: number;
    winner: 'home' | 'away' | null;
    reason: string;
    shootout: { home: number; away: number } | null;
  }) => void;
  /** Gamepad Start / menu button: the page owns pause so the pad shares its path. */
  onPauseToggle?: () => void;
}

export type { HumanInputState, ScoreSnapshot };
export { formatClock, scoreSnapshot };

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
  private frameTimes: number[] = [];
  private lastFrameAt = 0;
  private reduced = false;
  private debug?: HockeyDebugHandle;
  private hud!: Phaser.GameObjects.Text;
  private banner!: Phaser.GameObjects.Text;
  private inputState: HumanInputState = emptyHumanInput();
  private lastScoreKey = '';
  private selectedRole = 0;
  private keys?: RinkKeyWiring;
  /** Shared InputManager: the gamepad half of the same arcade model the keyboard uses. */
  private pad?: InputManager;
  private readonly frames = new FrameRecorder();
  private paused = false;
  private ended = false;
  /**
   * True once this scene has been torn down (Phaser shutdown/destroy nulls the
   * geom of every shape, so `puckDot.radius` throws). The debug handle checks
   * this and reports the last known values instead of touching dead objects.
   */
  private disposed = false;
  /** Last drawn puck radius in logical canvas pixels (what state() reports after teardown). */
  private puckRadiusLogical = PUCK_RADIUS_LOGICAL;

  constructor(options: HockeySceneOptions = {}) {
    super('frozen-crypt-rink');
    this.options = options;
    this.cameraFrame = cameraForPuck({ x: 0, y: 0 });
  }

  private readonly onMotion = (): void => {
    this.setReducedMotion(this.prefersReduced());
  };
  private readonly onPointerUp = (): void => {
    this.inputState.steer = null;
  };

  create(): void {
    this.match = createMatch(this.options.config);
    this.reduced = this.prefersReduced();

    this.load.once('complete', () => this.build());
    for (const sheet of Object.values(SHEETS)) {
      const frame = { frameWidth: CELL, frameHeight: CELL };
      this.load.spritesheet(sheet, assetUrl(`assets/sprites/${sheet}.png`), frame);
      this.load.spritesheet(`${sheet}-away`, assetUrl(`assets/sprites/${sheet}-away.png`), frame);
    }
    this.load.start();

    // Keyboard: window listeners, but scoped to the focusable rink slot and
    // never applied to interactive controls (Tab/Space on buttons stay native).
    this.keys = wireRinkInput(this.game.canvas?.parentElement ?? null, this.inputState, () => {
      /* held state is read on the next tick; nothing else to do here */
    });
    // Gamepad: the shared InputManager's poll() reads navigator.getGamepads()
    // each tick, so a controller is the same arcade model as the keyboard.
    this.pad = new InputManager();
    this.pad.attach(window);
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    motion?.addEventListener?.('change', this.onMotion);
    this.frames.start();

    // Pointer/touch: a press steers only while it is held; release and cancel
    // both clear it. Phaser gives the pointer in logical canvas coordinates.
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.inputState.steer = { x: p.x, y: p.y };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.isDown) this.inputState.steer = { x: p.x, y: p.y };
    });
    this.input.on('pointerup', this.onPointerUp);
    this.input.on('pointerupoutside', this.onPointerUp);
    this.game.canvas?.addEventListener('pointercancel', this.onPointerUp);
    this.events.once('shutdown', () => this.onShutdown());
  }

  /**
   * Scene teardown (Phaser shutdown emitted by game.destroy / reboot): drop
   * every page listener, then mark the scene disposed so the debug handle (and
   * anything else still holding it) stops reading Phaser objects whose geom was
   * nulled by Shape.preDestroy. Also drop the window.__mlh reference to a dead
   * handle so a stale script never reads a demolished scene — the next boot
   * installs its own handle.
   */
  private onShutdown(): void {
    this.disposed = true;
    this.keys?.detach();
    this.detach();
    const w = window as unknown as { __mlh?: HockeyDebugHandle };
    if (w.__mlh === this.debug) delete w.__mlh;
  }

  /** Remove every listener this scene added to the page. */
  private detach(): void {
    this.pad?.detach();
    this.pad = undefined;
    window
      .matchMedia?.('(prefers-reduced-motion: reduce)')
      .removeEventListener?.('change', this.onMotion);
    this.frames.stop();
    this.game.canvas?.removeEventListener('pointercancel', this.onPointerUp);
    clearHeld(this.inputState);
  }

  private prefersReduced(): boolean {
    return this.options.reducedMotion?.() ?? false;
  }

  private build(): void {
    this.rinkGfx = this.add.graphics().setDepth(0);
    this.effects = new HockeyEffects(this, VIEW.width, VIEW.height, {
      reducedMotion: this.reduced,
    });
    this.setReducedMotion(this.reduced);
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
        fontFamily: HUD_FONT,
        fontSize: '20px',
        color: '#d8e9f2',
        backgroundColor: '#0b1119cc',
        padding: { x: 8, y: 4 },
      })
      .setDepth(20);
    this.banner = this.add
      .text(VIEW.width / 2, VIEW.height * 0.3, '', {
        fontFamily: HUD_FONT,
        fontSize: '36px',
        color: '#ffd36b',
        align: 'center',
        stroke: '#1a0d10',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(21);

    this.scale.setGameSize(VIEW.width, VIEW.height);

    this.debug = this.makeDebug();
    (window as unknown as { __mlh?: HockeyDebugHandle }).__mlh = this.debug;
    this.render(0);
  }

  /** Final scoreboard data, shared by the debug handle and onMatchEnd. */
  private finalResult(): {
    home: number;
    away: number;
    winner: 'home' | 'away' | null;
    reason: string;
    shootout: { home: number; away: number } | null;
  } {
    return {
      home: this.match.stats.goals.home,
      away: this.match.stats.goals.away,
      winner: this.match.winner,
      reason: this.match.endReason ?? 'SCORE',
      shootout: this.match.shootout
        ? { home: this.match.shootout.home, away: this.match.shootout.away }
        : null,
    };
  }

  /** The debug handle exposed on window.__mlh for scripted screenshots/tests. */
  private makeDebug(): HockeyDebugHandle {
    return {
      state: () => ({
        phase: this.match.phase,
        period: this.match.period,
        clock: this.match.clock,
        clockText: formatClock(this.match.clock),
        score: { ...this.match.stats.goals },
        winner: this.match.winner,
        endReason: this.match.endReason,
        puck: {
          x: this.match.puck.x,
          y: this.match.puck.y,
          state: this.match.puck.state,
          carrier: this.match.puck.carrier,
        },
        puckScreen: { ...this.puckScreen() },
        /** The skater the human controls and its screen position (for input tests). */
        controlled: (() => {
          const c = this.controlledSkater();
          return {
            id: c.id,
            x: c.x,
            y: c.y,
            screen: worldToScreen(c, this.cameraFrame),
            steer: this.inputState.steer ? { ...this.inputState.steer } : null,
          };
        })(),
        puckRadiusPx: this.puckRadiusLogicalNow() * this.scaleFactor(),
        puckDiameterPx: this.puckRadiusLogicalNow() * 2 * this.scaleFactor(),
        frame: { ...this.cameraFrame },
        frameMs: [...this.frameTimes],
        pageFrames: this.frames.snapshot().frames,
        pageFrameMs: this.frames.snapshot().intervals,
        rinkFocused: this.keys?.isFocused() ?? false,
        paused: this.paused,
        reducedMotion: this.reduced,
      }),
      advance: (ticks: number) => {
        if (this.paused || this.disposed) return;
        for (let i = 0; i < ticks; i++) this.tickSim();
        this.render(0);
      },
      pause: (on: boolean) => {
        this.paused = on;
        this.accumulator = 0;
        clearHeld(this.inputState);
      },
      isPaused: () => this.paused,
      matchResult: () => this.finalResult(),
      demoShot: () => {
        if (this.disposed) return;
        if (this.match.phase !== 'PLAY') {
          this.match.phase = 'PLAY';
          this.match.phaseDelay = 0;
        }
        const shooter = this.controlledSkater();
        shooter.x = 40;
        shooter.y = 0;
        shoot(this.match, shooter, true);
        const ps = this.puckScreen();
        for (let i = 0; i < 6; i++)
          this.effects.updateTrail({ x: ps.x - (6 - i) * 18, y: ps.y }, true, 0.03);
        const last = this.match.events[this.match.events.length - 1];
        if (last) this.onEvent(last);
        this.render(0);
      },
      demoGoal: () => {
        if (this.disposed) return;
        this.match.phase = 'PLAY';
        this.match.phaseDelay = 0;
        const scorer: 'home' | 'away' = this.match.puck.x >= 0 ? 'home' : 'away';
        awardGoal(this.match, scorer);
        const last = this.match.events[this.match.events.length - 1];
        if (last) this.onEvent(last);
        this.publishScore();
        this.render(0);
      },
      setReducedMotion: (on: boolean) => this.setReducedMotion(on),
      bench: (ticks: number) => {
        // A tore-down scene has no canvas to measure; report an empty bench
        // rather than rendering into a destroyed display list.
        if (this.disposed) {
          return { frames: 0, avgMs: 0, p95Ms: 0, maxMs: 0, totalMs: 0, over33: 0 };
        }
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
            this.stepSim(frame);
          },
          () => this.render(1 / 60),
        );
      },
      press: (order, down) => {
        if (this.disposed) return;
        // Turbo is a hold; the others are one-shot orders that fire on the next tick.
        if (order === 'turbo') this.inputState.turbo = down;
        else if (down) this.inputState[order] = true;
      },
      steer: (target) => {
        if (this.disposed) return;
        this.inputState.steer = target ? { x: target.x, y: target.y } : null;
      },
      cycleSkater: () => {
        if (!this.disposed) this.cycleSkater();
      },
      key: (code, down) => {
        // Parity with the page wiring: a press is owned only while the rink
        // slot has focus and the target is not a control. A release is always
        // honoured for a key the rink latched (see rinkInputWiring.ts).
        if (down) {
          if (!ownsRinkKey(code, this.keys?.isFocused() ?? false, document.activeElement)) return;
        } else if (!this.inputState.keys.has(code)) {
          return;
        }
        applyHumanKey(this.inputState, code, down);
      },
      score: () => scoreSnapshot(this.match),
      resetFrameStats: () => this.frames.reset(),
      flashAlpha: () => (this.disposed ? { fill: 0, alpha: 0 } : this.effects.flashAlpha()),
      advanceEffects: (seconds: number) => {
        if (this.disposed) return;
        const step = 1 / 60;
        for (let t = 0; t < seconds; t += step) this.effects.update(step);
      },
    };
  }

  private setReducedMotion(on: boolean): void {
    this.reduced = on;
    // The effects object only exists after the sprite sheets load; a media
    // query change can land before then, so guard and re-sync in build().
    this.effects?.setReducedMotion(on);
  }

  /** Canvas CSS pixels per logical canvas pixel. */
  private scaleFactor(): number {
    if (this.disposed) return 1;
    const canvas = this.game.canvas;
    return canvas ? canvas.clientWidth / VIEW.width : 1;
  }

  /**
   * The puck dot's logical radius, tracking the last drawn value once the scene
   * is torn down: Shape.preDestroy nulls the Arc's geom, so reading `radius`
   * after shutdown throws (CIE 2026-12-27, hockey-full-match desktop spec).
   */
  private puckRadiusLogicalNow(): number {
    if (this.disposed) return this.puckRadiusLogical;
    const r = this.puckDot.radius;
    if (Number.isFinite(r)) this.puckRadiusLogical = r;
    return r;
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
      mates[this.selectedRole % Math.max(1, mates.length)] ??
      mates[0] ??
      this.match.players[0]!
    );
  }

  private onIceMates(): Skater[] {
    const team = this.humanTeam();
    return this.match.players.filter((p) => p.team === team && p.role < 3 && p.penaltyBox <= 0);
  }

  private cycleSkater(step = 1): void {
    const mates = this.onIceMates();
    if (!mates.length) return;
    this.selectedRole = (this.selectedRole + step + mates.length) % mates.length;
  }

  private buildFrame(): InputFrame {
    const st = this.inputState;
    if (st.cycle > 0) for (let i = 0; i < st.cycle; i++) this.cycleSkater(1);
    else if (st.cycle < 0) for (let i = 0; i < -st.cycle; i++) this.cycleSkater(-1);
    st.cycle = 0;

    const ctrl = this.controlledSkater();
    const move = moveVector(st, worldToScreen(ctrl, this.cameraFrame));
    const frame: InputFrame = {
      move: { [ctrl.id]: move },
      pass: [],
      shoot: [],
      check: [],
      turbo: [],
    };
    if (st.pass) {
      frame.pass?.push(ctrl.id);
      st.pass = false;
    }
    if (st.shoot) {
      frame.shoot?.push(ctrl.id);
      st.shoot = false;
    }
    if (st.check) {
      frame.check?.push(ctrl.id);
      st.check = false;
    }
    if (st.turbo || st.padTurbo) frame.turbo?.push(ctrl.id);
    return frame;
  }

  /** Advance one fixed sim tick with an explicit input frame (also used by bench). */
  private stepSim(frame: InputFrame): void {
    const before = this.match.events.length;
    step(this.match, frame);
    for (let i = before; i < this.match.events.length; i++) this.onEvent(this.match.events[i]!);
    const ctrl = this.controlledSkater();
    this.audio.skate(Math.hypot(ctrl.vx, ctrl.vy));
  }

  private tickSim(): void {
    if (this.paused) return;
    this.stepSim(this.buildFrame());
    if (this.match.phase === 'MATCH_END' && !this.ended) {
      this.ended = true;
      this.options.onMatchEnd?.(this.finalResult());
    }
  }

  /** Push the displayed score/clock to the page only when a displayed value changed. */
  private publishScore(): void {
    const snap = scoreSnapshot(this.match);
    const key = `${scoreKey(snap)}/${snap.phase}`;
    if (key === this.lastScoreKey) return;
    this.lastScoreKey = key;
    this.options.onScore?.(snap);
  }

  private onEvent(e: SimEvent): void {
    this.audio.play(e);
    const puck = this.puckScreen();
    // The net mouth is drawn at the sim's goal line, so the bulge lands there too.
    const goal = worldToScreen({ x: goalXFor(e.team), y: 0 }, this.cameraFrame);
    this.effects.onEvent(e, puck, goal);
    this.publishScore();
  }

  private puckScreen(): Vec {
    return worldToScreen(this.match.puck, this.cameraFrame);
  }

  /**
   * Read one poll from the shared InputManager and fold the gamepad into the
   * same input state the keyboard writes: stick/d-pad skate, A shoots, B
   * passes, C checks and holds turbo, START asks the page to pause. The pad is
   * read even while paused so START can resume; gameplay orders are dropped
   * while paused so nothing queues behind the pause screen.
   *
   * START comes from the InputManager's own edge latch (`snap.pressed.START`),
   * never from a second raw `navigator.getGamepads()` read: the page's P-key
   * handler stops KeyP before it reaches this manager, so the latch is the
   * controller's START alone (and is consumed by this poll).
   */
  private pumpGamepad(): void {
    if (!this.pad) return;
    const snap = this.pad.poll(0);
    if (snap.pressed.START) this.options.onPauseToggle?.();
    if (this.paused) {
      this.inputState.pad = null;
      return;
    }
    const mag = Math.hypot(snap.x, snap.y);
    this.inputState.pad = mag > 0 ? { x: snap.x, y: snap.y } : null;
    if (snap.pressed.A) this.inputState.shoot = true;
    if (snap.pressed.B) this.inputState.pass = true;
    if (snap.pressed.C) this.inputState.check = true;
    this.inputState.padTurbo = snap.buttons.C;
  }

  override update(_time: number, delta: number): void {
    if (!this.match || !this.rinkGfx || this.disposed) return;
    this.pumpGamepad();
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
    // Once Phaser tore the display list down every Arc/Rectangle here has a
    // null geom; rendering into it would throw. A disposed scene draws nothing.
    if (this.disposed) return;
    const target = cameraForPuck(this.match.puck);
    // Reduced motion: no camera easing, the frame snaps to the target.
    this.cameraFrame = this.reduced ? target : easeCamera(this.cameraFrame, target, dt);
    drawRink(
      this.rinkGfx,
      this.cameraFrame,
      { reducedMotion: this.reduced },
      VIEW.width,
      VIEW.height,
    );

    const ctrl = this.controlledSkater();
    // Skaters and goalies from the four existing sprite sheets.
    const frameIdx = this.reduced ? 0 : Math.floor(this.match.time * 8) % 6;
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
      const mine = p.id === ctrl.id;
      a.marker.setPosition(s.x, s.y - 20 * scale);
      a.marker.setRadius(Math.max(2, 3.5 * scale));
      a.marker.setFillStyle(0xffd36b, mine ? 1 : 0);
      a.ring.setPosition(s.x, s.y);
      a.ring.setRadius(Math.max(4, 12 * scale));
      a.ring.setStrokeStyle(Math.max(1, 1.5 * scale), 0x6df2c1, mine ? 0.95 : 0);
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

    const snap = scoreSnapshot(this.match);
    this.hud.setText(
      `P${snap.period}  ${snap.clock}   ${snap.home} - ${snap.away}   ${snap.phase}`,
    );
    const banner = bannerText(this.match);
    if (banner !== this.banner.text) this.banner.setText(banner);
    this.publishScore();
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
      autoCenter: Phaser.Scale.NO_CENTER,
      width: VIEW.width,
      height: VIEW.height,
    },
    render: { antialias: false, roundPixels: true },
    scene: new RinkScene(options),
  });
}

/** Pure helpers re-exported for tests and callers. */
export { cameraForPuck, worldToScreen, puckScreenRadius, drawRink };
