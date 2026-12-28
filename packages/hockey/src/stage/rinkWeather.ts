/** Ice chips from skates and hits, breath in the cold, sparks over the fires and drifting snow. */
import {
  randomSource,
  toPicture,
  type GroundCamera,
  type GroundView,
  type ParticleKind,
  type Particles,
} from '@monster-league/shared-core/stage';
import { FIRES } from './castle';
import { HALF_WIDTH } from './rinkShape';
import type { SkaterView } from './skaters';

const colours = (...rgb: number[]): number[] => rgb.map(toPicture);

const CHIPS: ParticleKind = {
  colours: colours(0xffffff, 0xffffff, 0xffffff, 0x6db6ff, 0x4992db),
  shade: toPicture(0x4992db),
  life: [0.35, 0.9],
  fall: 70,
  drag: 0.35,
  sway: 0,
  size: 2,
  lies: true,
};
const BREATH: ParticleKind = {
  colours: colours(0xffffff, 0xdbdbff, 0xb6b6db),
  life: [0.4, 0.8],
  fall: -3,
  drag: 0.08,
  sway: 0.6,
  size: 2,
  lies: false,
};
const EMBER: ParticleKind = {
  colours: colours(0xffdb6d, 0xffb624, 0xff6d00, 0xdb4900, 0x922400, 0x490024),
  life: [1.2, 2.8],
  fall: -4,
  drag: 0.5,
  sway: 2.4,
  size: 1,
  lies: false,
};
const SNOW: ParticleKind = {
  colours: colours(0xffffff, 0xdbdbff, 0xffffff),
  life: [4, 7],
  fall: 0.4,
  drag: 0.9,
  sway: 1.6,
  size: 1,
  lies: false,
};
const STARS: ParticleKind = {
  colours: colours(0xffffdb, 0xffdb49, 0xff9224, 0xdb2449, 0x6d2492),
  life: [0.7, 1.7],
  fall: 24,
  drag: 0.4,
  sway: 0,
  size: 2,
  lies: false,
};

/** Skaters who turn or stop harder than this (feet per second, per second) throw ice. */
const HARD_TURN = 95;

export class RinkWeather {
  private readonly particles: Particles;
  private readonly random = randomSource(12);
  private readonly speeds = new Map<string, { vu: number; vw: number }>();
  /** Seconds the fires still blaze after a goal. */
  private blaze = 0;

  constructor(particles: Particles) {
    this.particles = particles;
  }

  blow(dt: number, skaters: readonly SkaterView[], view: GroundView, camera: GroundCamera): void {
    if (dt <= 0) return;
    const far = camera.w + view.ahead[0]! + 10;
    for (const { u, w } of FIRES) {
      if (w < camera.w - 6 || w > far || this.random() > dt * (this.blaze > 0 ? 32 : 4)) continue;
      const vz = this.blaze > 0 ? 15 : 5;
      this.particles.add(EMBER, 1, { u, w, z: 12, vz, spread: this.blaze > 0 ? 5 : 2 });
    }
    this.blaze = Math.max(0, this.blaze - dt);
    if (this.random() < dt * 9) {
      const u = camera.u + (this.random() - 0.5) * 120;
      const w = camera.w + this.random() * (far - camera.w);
      this.particles.add(SNOW, 1, { u, w, z: 20 + this.random() * 12, vz: -3.5, spread: 1 });
    }
    for (const skater of skaters) {
      const { id, vu, vw } = skater;
      const before = this.speeds.get(id);
      this.speeds.set(id, { vu, vw });
      if (before && skater.move === 'run') {
        const [du, dw] = [before.vu - vu, before.vw - vw];
        const force = Math.hypot(du, dw) / dt;
        if (force > HARD_TURN && this.random() < dt * 45) {
          this.spray(skater, 3, { u: before.vu, w: before.vw });
        }
      }
      if (skater.move !== 'fall' && this.random() < dt * 0.4) this.breathe(skater);
    }
  }

  /** Ice flies from a spot, mostly along `way`. */
  spray(at: { u: number; w: number }, amount: number, way: { u: number; w: number }): void {
    const size = Math.hypot(way.u, way.w) || 1;
    this.particles.add(CHIPS, amount, {
      u: at.u,
      w: at.w,
      vu: (way.u / size) * 12,
      vw: (way.w / size) * 12,
      vz: 12,
      spread: 10,
    });
  }

  /** Sparks and ice over the net, and all fires blaze up. */
  goal(at: { u: number; w: number }): void {
    this.blaze = 2.2;
    for (const side of [-1, 1]) {
      const post = { u: at.u + side * 4.5, w: at.w, z: 4 };
      this.particles.add(STARS, 95, { ...post, vu: side * 7, vz: 27, spread: 17 });
    }
    this.particles.add(CHIPS, 30, { ...at, z: 1, vz: 14, spread: 16 });
  }

  flurry(amount: number, camera: GroundCamera): void {
    for (let i = 0; i < amount; i++) {
      const u = camera.u + (this.random() - 0.5) * HALF_WIDTH * 2;
      const w = camera.w + this.random() * 110;
      this.particles.add(SNOW, 1, { u, w, z: this.random() * 20, vz: -1, spread: 1 });
    }
  }

  private breathe({ u, w, facing, vu, vw }: SkaterView): void {
    const turn = (facing * Math.PI) / 4;
    const [du, dw] = [Math.sin(turn), Math.cos(turn)];
    this.particles.add(BREATH, 3, {
      u: u + du * 1.6,
      w: w + dw,
      z: 6.4,
      vu: vu * 0.5 + du * 4,
      vw: vw * 0.5 + dw * 4,
      spread: 1.2,
    });
  }
}
