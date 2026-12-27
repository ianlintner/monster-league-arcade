/* eslint-disable max-lines -- one Phaser scene owns sim, render, input and the scripted debug seam by design. */
/**
 * RinkScene — the playable hockey scene. Draws the code-only rink, drives the
 * merged pure sim at a fixed 60 Hz, and renders the four existing faction
 * sprite sheets for every skater and goalie.
 *
 * Every key, finger and gamepad goes through one shared InputManager, polled once
 * per player and tick: `inputModel.ts` has the key maps, `rinkInputWiring.ts` decides
 * which presses on the page are the game's, and the page's order pads press buttons
 * on the same manager.
 */
import * as Phaser from 'phaser';
import { assetUrl } from '@monster-league/shared-core';
import type { FactionId, InputManager, InputSnapshot } from '@monster-league/shared-core';
import { createMatch, step } from '../sim/sim';
import { awardGoal, shoot } from '../sim/actions';
import { canSkipBreak, skipBreak } from '../sim/pace';
import { TICK } from '../sim/types';
import type { InputFrame, MatchConfig, MatchState, SimEvent, Skater, Vec } from '../sim/types';
import { cameraForPuck, easeCamera, puckScreenRadius, VIEW, worldToScreen } from './camera';
import type { CameraFrame } from './camera';
import { drawRink, goalXFor, HUD_FONT } from './rinkArt';
import { HockeyEffects } from './hockeyEffects';
import { HockeyAudio } from './hockeyAudio';
import type { HockeyAudioSink } from './hockeyAudio';
import { runBench } from './bench';
import { controlledSkater, humanFrame, humanSlots } from './humanPlayers';
import type { HumanSlot } from './humanPlayers';
import { createHockeyInput, steerToward } from './inputModel';
import { wireRinkInput } from './rinkInputWiring';
import type { RinkInputWiring } from './rinkInputWiring';
import { FrameRecorder } from './frameRecorder';
import { skaterCell } from './skaterFrames';
import { canvasScale, emptyBench, puckMetrics } from './teardown';
import {
  bannerText,
  formatClock,
  matchResult,
  playLabel,
  scoreKey,
  scoreSnapshot,
} from './scoreboard';
import type { MatchResult, ScoreSnapshot } from './scoreboard';
import type { HockeyDebugHandle } from './debugHandle';
export type { HockeyDebugHandle };

const SHEETS: Record<FactionId, string> = {
  reapers: 'boneyard_reapers',
  deadskins: 'rotting_deadskins',
  nightstalkers: 'transylvania_nightstalkers',
  ghouls: 'salem_bayou_ghouls',
};
const CELL = 48;
/** Ring under each human's skater: player one, then player two. */
const PLAYER_RINGS = [0x6df2c1, 0xff7ad9] as const;
/** Player marker + puck-carrier ring sizes in logical canvas pixels. */
export const PUCK_RADIUS_LOGICAL = 9;

export interface HockeySceneOptions {
  config?: Partial<MatchConfig>;
  /** The page's controls, when its order pads press the same buttons. */
  input?: InputManager;
  audioSink?: HockeyAudioSink | null;
  /** Called whenever the displayed score, clock, period or phase changes. */
  onScore?: (score: ScoreSnapshot) => void;
  reducedMotion?: () => boolean;
  /** Fired once when the clock and any shootout have settled. */
  onMatchEnd?: (result: MatchResult) => void;
  /** P or a gamepad's Start: the page owns pause, so they share the button's path. */
  onPauseToggle?: () => void;
}

export type { MatchResult, ScoreSnapshot };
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
  /** One entry per local player; touch and pointer always drive the first. */
  private players: HumanSlot[] = humanSlots(['home']);
  private lastScoreKey = '';
  private controls!: InputManager;
  private wiring?: RinkInputWiring;
  /** Kept, because only the object that got the listener can take it off again. */
  private motion?: MediaQueryList;
  private readonly frames = new FrameRecorder();
  private paused = false;
  private ended = false;
  /**
   * True once this scene has been torn down (Phaser nulls the geom of every
   * shape, so `puckDot.radius` throws). The debug handle checks this and reports
   * the last known values instead of touching dead objects.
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
  /** The finger (or mouse) that went down on the ice. No other one steers or lets go. */
  private finger: (Vec & { id: number }) | null = null;
  private readonly onPointerDown = (p: Phaser.Input.Pointer): void => {
    this.finger = { id: p.id, x: p.x, y: p.y };
  };
  private readonly onPointerMove = (p: Phaser.Input.Pointer): void => {
    if (p.isDown && p.id === this.finger?.id) this.onPointerDown(p);
  };
  private readonly onPointerUp = (p: Phaser.Input.Pointer): void => {
    if (p.id === this.finger?.id) this.dropFinger();
  };
  private readonly dropFinger = (): void => {
    this.finger = null;
  };
  private readonly letGo = (): void => {
    this.controls.release();
    this.dropFinger();
  };

  /** The player the pointer and the touch pads drive. */
  private get p1(): HumanSlot {
    return this.players[0]!;
  }

  create(): void {
    this.match = createMatch(this.options.config);
    this.players = humanSlots(this.match.cfg.humans);
    this.reduced = this.prefersReduced();

    this.load.once('complete', () => this.build());
    for (const sheet of Object.values(SHEETS)) {
      const frame = { frameWidth: CELL, frameHeight: CELL };
      this.load.spritesheet(sheet, assetUrl(`assets/sprites/${sheet}.png`), frame);
      this.load.spritesheet(`${sheet}-away`, assetUrl(`assets/sprites/${sheet}-away.png`), frame);
    }
    this.load.start();

    this.controls = this.options.input ?? createHockeyInput(this.players.length);
    this.wiring = wireRinkInput({
      host: this.game.canvas?.parentElement ?? null,
      input: this.controls,
      onRelease: this.letGo,
      onPressOutside: this.dropFinger,
    });
    this.motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.motion?.addEventListener?.('change', this.onMotion);
    this.frames.start();

    // Pointer/touch: a press steers only while it is held; release and cancel
    // both clear it. Phaser gives the pointer in logical canvas coordinates.
    this.input.on('pointerdown', this.onPointerDown);
    this.input.on('pointermove', this.onPointerMove);
    this.input.on('pointerup', this.onPointerUp);
    this.input.on('pointerupoutside', this.onPointerUp);
    this.game.canvas?.addEventListener('pointercancel', this.dropFinger);
    // Phaser emits only 'destroy' for game.destroy() (how a rematch replaces the
    // match) and only 'shutdown' when a scene is stopped; either one ends us.
    this.events.once('shutdown', this.dispose);
    this.events.once('destroy', this.dispose);
  }

  /**
   * Scene teardown: drop every page listener and frame loop, then mark the scene
   * disposed so anything still holding the debug handle stops reading Phaser
   * objects whose geom is gone. window.__mlh is removed too, unless a newer
   * match already put its own handle there.
   */
  private readonly dispose = (): void => {
    if (this.disposed) return;
    this.disposed = true;
    this.wiring?.detach();
    this.motion?.removeEventListener?.('change', this.onMotion);
    this.frames.stop();
    this.game.canvas?.removeEventListener('pointercancel', this.dropFinger);
    const w = window as unknown as { __mlh?: HockeyDebugHandle };
    if (w.__mlh === this.debug) delete w.__mlh;
  };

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

  /** The debug handle exposed on window.__mlh for scripted screenshots/tests. */
  private makeDebug(): HockeyDebugHandle {
    return {
      state: () => {
        const metrics = puckMetrics(
          this.disposed,
          this.puckDot,
          this.puckRadiusLogical,
          this.scaleFactor(),
        );
        this.puckRadiusLogical = metrics.radiusLogical;
        return {
          seed: this.match.cfg.seed,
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
            const c = controlledSkater(this.match, this.p1);
            return { id: c.id, x: c.x, y: c.y, screen: worldToScreen(c, this.cameraFrame) };
          })(),
          humans: this.players.map((player) => {
            const c = controlledSkater(this.match, player);
            return { team: player.team, id: c.id, x: c.x, y: c.y };
          }),
          puckRadiusPx: metrics.radiusPx,
          puckDiameterPx: metrics.diameterPx,
          frame: { ...this.cameraFrame },
          frameMs: [...this.frameTimes],
          pageFrames: this.frames.snapshot().frames,
          pageFrameMs: this.frames.snapshot().intervals,
          rinkFocused: this.wiring?.isFocused() ?? false,
          paused: this.paused,
          reducedMotion: this.reduced,
        };
      },
      advance: (ticks: number) => {
        if (this.paused || this.disposed) return;
        for (let i = 0; i < ticks; i++) this.tickSim();
        this.render(0);
      },
      pause: (on: boolean) => {
        this.paused = on;
        this.accumulator = 0;
        // The button that chose RESUME must not also shoot on the next tick.
        this.letGo();
      },
      isPaused: () => this.paused,
      matchResult: () => matchResult(this.match),
      events: (from = 0) => this.match.events.slice(from).map((event) => ({ ...event })),
      skaters: () =>
        this.match.players.map(({ id, team, role, x, y, penaltyBox }) => {
          return { id, team, role, x, y, penaltyBox };
        }),
      demoShot: () => {
        if (this.disposed) return;
        if (this.match.phase !== 'PLAY') {
          this.match.phase = 'PLAY';
          this.match.phaseDelay = 0;
        }
        const shooter = controlledSkater(this.match, this.p1);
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
        // A torn-down scene has no canvas to measure; report an empty bench
        // rather than rendering into a destroyed display list.
        if (this.disposed) return emptyBench();
        const id = controlledSkater(this.match, this.p1).id;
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

  /** Canvas CSS pixels per logical canvas pixel (1 once the scene is torn down). */
  private scaleFactor(): number {
    return canvasScale(this.disposed, this.game.canvas?.clientWidth);
  }

  private sheetFor(p: Skater): string {
    const faction: FactionId =
      p.team === 'home' ? this.match.cfg.homeFaction : this.match.cfg.awayFaction;
    const sheet = SHEETS[faction];
    return p.team === 'home' ? sheet : `${sheet}-away`;
  }

  /** Advance one fixed sim tick with an explicit input frame (also used by bench). */
  private stepSim(frame: InputFrame): void {
    const before = this.match.events.length;
    step(this.match, frame);
    for (let i = before; i < this.match.events.length; i++) this.onEvent(this.match.events[i]!);
    const ctrl = controlledSkater(this.match, this.p1);
    this.audio.skate(Math.hypot(ctrl.vx, ctrl.vy));
  }

  private tickSim(): void {
    if (this.paused) return;
    const controls = this.pollControls();
    if (this.paused) return; // Start was among them
    // Between periods (and at the final horn) any player's SHOOT ends the wait.
    if (controls.some(({ pressed }) => pressed.A)) skipBreak(this.match);
    this.stepSim(humanFrame(this.match, this.players, controls));
    if (this.match.phase === 'MATCH_END' && !this.ended) {
      this.ended = true;
      this.options.onMatchEnd?.(matchResult(this.match));
    }
  }

  /**
   * One poll per player. The manager hands out each press in exactly one poll, so a tick
   * gets it once, and a frame that is too short for a tick loses none.
   */
  private pollControls(): InputSnapshot[] {
    const skater = worldToScreen(controlledSkater(this.match, this.p1), this.cameraFrame);
    this.controls.setTouchStick(this.p1.player, steerToward(this.finger, skater));
    const polled = this.players.map(({ player }) => this.controls.poll(player));
    if (polled.some(({ pressed }) => pressed.START)) this.options.onPauseToggle?.();
    return polled;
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

  override update(_time: number, delta: number): void {
    if (!this.match || !this.rinkGfx || this.disposed) return;
    // No ticks while paused, but Start must still resume. Every other press is dropped
    // here, so nothing queues up behind the pause screen.
    if (this.paused) this.pollControls();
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

    const driven = this.players.map((player) => controlledSkater(this.match, player).id);
    // Skaters and goalies from the four existing sprite sheets.
    for (const p of this.match.players) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      const s = worldToScreen(p, this.cameraFrame);
      const scale = (VIEW.width / this.cameraFrame.viewWidth) * 0.32;
      a.img.setPosition(s.x, s.y).setScale(scale);
      a.img.setFrame(skaterCell(p, this.match.time, this.reduced));
      const driver = driven.indexOf(p.id);
      const mine = driver >= 0;
      const colour = PLAYER_RINGS[Math.max(0, driver)] ?? PLAYER_RINGS[0];
      a.marker.setPosition(s.x, s.y - 20 * scale);
      a.marker.setRadius(Math.max(2, 3.5 * scale));
      a.marker.setFillStyle(0xffd36b, mine ? 1 : 0);
      a.ring.setPosition(s.x, s.y);
      a.ring.setRadius(Math.max(4, 12 * scale));
      a.ring.setStrokeStyle(Math.max(1, 1.5 * scale), colour, mine ? 0.95 : 0);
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
      `P${snap.period}  ${snap.clock}   ${snap.home} - ${snap.away}   ${playLabel(this.match)}`,
    );
    const skippable = canSkipBreak(this.match) ? '\nSHOOT TO SKIP' : '';
    const banner = `${bannerText(this.match)}${skippable}`;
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
    // Phaser also tracks fingers on the order pads. With its default of one, a thumb
    // already holding TURBO would leave no pointer for the finger that steers.
    input: { activePointers: 3 },
    scene: new RinkScene(options),
  });
}

/** Pure helpers re-exported for tests and callers. */
export { cameraForPuck, worldToScreen, puckScreenRadius, drawRink };
