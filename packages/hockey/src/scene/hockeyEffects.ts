/**
 * hockeyEffects — presentation-only juice driven by sim events and puck motion.
 * All effects are Phaser shapes tweened by the scene, and every burst is skipped
 * or shortened when reduced motion is requested.
 */
import type { GameObjects, Scene } from 'phaser';
import type { SimEvent, Vec } from '../sim/types';

export interface EffectsOptions {
  reducedMotion: boolean;
}

export const TRAIL_LENGTH = 8;
export const SPRAY_COUNT = 6;
export const FLASH_MS = 420;

export class HockeyEffects {
  private readonly trail: GameObjects.Arc[] = [];
  private trailHead = 0;
  private trailAccum = 0;
  private readonly puffs: Array<{ obj: GameObjects.Arc; life: number; vx: number; vy: number }> =
    [];
  private flash?: GameObjects.Rectangle;
  private flashLife = 0;
  private bulge?: GameObjects.Arc;
  private bulgeLife = 0;

  constructor(
    private readonly scene: Scene,
    width: number,
    height: number,
    private opts: EffectsOptions,
  ) {
    void width;
    void height;
    for (let i = 0; i < TRAIL_LENGTH; i++) {
      const dot = scene.add.circle(-100, -100, 5, 0xffe066, 0.85 - i * 0.06).setDepth(12);
      this.trail.push(dot);
    }
    this.flash = scene.add
      .rectangle(width / 2, height / 2, width, height, 0xffe08a, 0)
      .setDepth(30);
  }

  setReducedMotion(reduced: boolean): void {
    this.opts = { ...this.opts, reducedMotion: reduced };
  }

  /** Draw a fading trail behind a shot. Called every frame while puck.shotActive. */
  updateTrail(pos: Vec, active: boolean, dt = 1 / 60): void {
    if (!active || this.opts.reducedMotion) {
      for (const dot of this.trail) dot.setPosition(-100, -100);
      this.trailAccum = 0;
      return;
    }
    // Stamp a dot every 25 ms so the ring buffer spread is time-based, not
    // frame-based: a 60 fps frame and a 30 fps frame leave the same trail.
    this.trailAccum += dt;
    if (this.trailAccum >= 0.025) {
      this.trailAccum = 0;
      const dot = this.trail[this.trailHead]!;
      dot.setPosition(pos.x, pos.y);
      this.trailHead = (this.trailHead + 1) % TRAIL_LENGTH;
    }
    for (let i = 0; i < this.trail.length; i++) {
      const age = (this.trailHead - i - 1 + TRAIL_LENGTH) % TRAIL_LENGTH;
      this.trail[i]!.setAlpha(Math.max(0, 0.85 - age * 0.09));
      this.trail[i]!.setScale(Math.max(0.3, 1 - age * 0.07));
    }
  }

  /** Ice spray on a hard stop, check or board rebound. */
  spray(pos: Vec, dirX: number): void {
    if (this.opts.reducedMotion) return;
    const count = SPRAY_COUNT;
    for (let i = 0; i < count; i++) {
      const puff = this.scene.add.circle(pos.x, pos.y, 1.6 + (i % 3), 0xdff2ff, 0.85).setDepth(11);
      const spread = (i - count / 2) * 0.35;
      this.puffs.push({ obj: puff, life: 0.32, vx: -dirX * (30 + i * 4), vy: spread * 40 });
    }
  }

  /** Net bulge when the puck hits the back of the net. */
  netBulge(pos: Vec): void {
    if (this.opts.reducedMotion) return;
    this.bulge?.destroy();
    this.bulge = this.scene.add.circle(pos.x, pos.y, 9, 0xd8e3ea, 0.5).setDepth(13);
    this.bulgeLife = 0.4;
  }

  /** White-ice goal flash across the whole viewport. */
  goalFlash(): void {
    if (!this.flash) return;
    // The rectangle's alpha stays 1; the fill alpha is what fades, because a
    // rectangle created with fill alpha 0 renders nothing no matter its alpha.
    this.flashLife = this.opts.reducedMotion ? 0.12 : FLASH_MS / 1000;
    this.flash.setFillStyle(0xffe08a, this.opts.reducedMotion ? 0.18 : 0.7);
  }

  /** Snapshot of the goal-flash rectangle (fill alpha of the rect, object alpha). */
  flashAlpha(): { fill: number; alpha: number } {
    return { fill: this.flash?.fillAlpha ?? 0, alpha: this.flash?.alpha ?? 0 };
  }

  /** React to a sim event with the matching juice. Screen positions are already resolved. */
  onEvent(event: SimEvent, puckScreen: Vec, goalScreen: Vec): void {
    switch (event.kind) {
      case 'shot':
        this.spray(puckScreen, 1);
        break;
      case 'save':
      case 'post':
      case 'board_rebound':
      case 'check':
        this.spray(puckScreen, -1);
        break;
      case 'goal':
        // goalFlash fires once, from here; the scene does not call it again.
        this.netBulge(goalScreen);
        this.goalFlash();
        this.spray(puckScreen, 1);
        break;
      default:
        break;
    }
  }

  /** Advance timed effects. */
  update(dt: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        p.obj.destroy();
        this.puffs.splice(i, 1);
        continue;
      }
      p.obj.x += p.vx * dt;
      p.obj.y += p.vy * dt;
      p.obj.setAlpha((p.life / 0.32) * 0.85);
    }
    if (this.flash && this.flashLife > 0) {
      this.flashLife -= dt;
      const k = Math.max(0, this.flashLife / (FLASH_MS / 1000));
      this.flash.setFillStyle(0xffe08a, k * (this.opts.reducedMotion ? 0.18 : 0.7));
    }
    if (this.bulge && this.bulgeLife > 0) {
      this.bulgeLife -= dt;
      this.bulge.setScale(1 + (0.4 - this.bulgeLife) * 1.2);
      this.bulge.setAlpha(Math.max(0, (this.bulgeLife / 0.4) * 0.5));
      if (this.bulgeLife <= 0) {
        this.bulge.destroy();
        this.bulge = undefined;
      }
    }
  }
}
