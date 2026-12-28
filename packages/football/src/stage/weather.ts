/** Embers over the fires, breath in the cold, and turf torn up by running feet and tackles. */
import {
  randomSource,
  toPicture,
  type GroundCamera,
  type GroundView,
  type ParticleKind,
  type Particles,
} from '@monster-league/shared-core/stage';
import { FIRES } from './graveyard';
import type { Player } from './players';

const colours = (...rgb: number[]): number[] => rgb.map(toPicture);

const EMBER: ParticleKind = {
  colours: colours(0xffdb6d, 0xffb624, 0xff6d00, 0xdb4900, 0x922400, 0x490024),
  life: [1.4, 3.2],
  fall: -1.1,
  drag: 0.55,
  sway: 0.9,
  size: 1,
  lies: false,
};
const BREATH: ParticleKind = {
  colours: colours(0x9292b6, 0x6d6d92, 0x49496d),
  life: [0.4, 0.8],
  fall: -0.8,
  drag: 0.08,
  sway: 0.2,
  size: 2,
  lies: false,
};
const TURF: ParticleKind = {
  colours: colours(0x6d9224, 0x496d24, 0x6d4924, 0x492424),
  life: [0.6, 1.3],
  fall: 26,
  drag: 0.6,
  sway: 0,
  size: 2,
  lies: true,
};
/** A bit of earth from under a boot. */
const CLOD: ParticleKind = {
  colours: colours(0x92926d, 0x6d6d24, 0x492424),
  life: [0.35, 0.7],
  fall: 24,
  drag: 0.5,
  sway: 0,
  size: 2,
  lies: false,
};
const BONES: ParticleKind = {
  colours: colours(0xffffdb, 0xffffdb, 0xdbdbb6, 0xb6b692),
  life: [1.6, 2.6],
  fall: 24,
  drag: 0.6,
  sway: 0,
  size: 2,
  lies: true,
};

/** Embers further away than this many yards would be lost in the picture. */
const SEEN = 48;

/** The bright line a thrown ball draws. */
const TRAIL: ParticleKind = {
  colours: colours(0xffffdb, 0xffdb6d, 0xdb9249, 0x924924),
  life: [0.14, 0.26],
  fall: 0,
  drag: 1,
  sway: 0,
  size: 2,
  lies: false,
};

/** What flies from the posts when a kick is good. */
const SPARK: ParticleKind = {
  colours: colours(0xffffdb, 0xffff6d, 0xffb600, 0xff6d00, 0x924900),
  life: [0.3, 0.75],
  fall: 9,
  drag: 0.5,
  sway: 0,
  size: 2,
  lies: false,
};

/** A spot above the field. */
interface InAir {
  readonly u: number;
  readonly w: number;
  readonly lift: number;
}

export class FieldWeather {
  private readonly particles: Particles;
  private readonly random = randomSource(7);

  constructor(particles: Particles) {
    this.particles = particles;
  }

  /** Embers rise from the fires in view, and now and then a player breathes out. */
  blow(dt: number, players: readonly Player[], view: GroundView, camera: GroundCamera): void {
    const far = camera.w + Math.min(view.ahead[0]!, SEEN) + 4;
    for (const { u, w, bowl } of FIRES) {
      if (w < camera.w - 4 || w > far) continue;
      if (this.random() < dt * (bowl ? 5 : 0.7)) {
        this.particles.add(EMBER, 1, { u, w, z: bowl ? 5.4 : 1.6, vz: 1.4, spread: 0.6 });
      }
    }
    for (const player of players) {
      if (player.move === 'run' && player.speed > 4 && this.random() < dt * 7) {
        const [vu, vw] = [player.vu * -0.12, player.vw * -0.12];
        this.particles.add(CLOD, 1, { u: player.u, w: player.w - 0.1, vu, vw, vz: 3, spread: 1.6 });
      }
      const upright = player.move === 'stand' || player.move === 'run';
      if (!upright || this.random() > dt * 0.45) continue;
      const turn = (player.facing * Math.PI) / 4;
      const [du, dw] = [Math.sin(turn), Math.cos(turn)];
      this.particles.add(BREATH, 3, {
        u: player.u + du * 0.8,
        w: player.w + dw * 0.4,
        z: 3,
        vu: player.vu * 0.5 + du * 1.6,
        vw: player.vw * 0.5 + dw * 1.6,
        spread: 0.5,
      });
    }
  }

  /** Embers all over the field in view, however many are asked for. */
  flurry(amount: number, camera: GroundCamera): void {
    for (let i = 0; i < amount; i++) {
      const [u, w] = [camera.u + (this.random() - 0.5) * 44, camera.w + this.random() * 30];
      this.particles.add(EMBER, 1, { u, w, z: this.random() * 6, vz: 1, spread: 1 });
    }
  }

  /** A thrown ball leaves a short bright trail on the way it just came. */
  trail(from: InAir, to: InAir): void {
    for (const share of [0, 0.5]) {
      const between = (a: number, b: number): number => a + (b - a) * share;
      const [u, w] = [between(from.u, to.u), between(from.w, to.w)];
      this.particles.add(TRAIL, 1, { u, w, z: between(from.lift, to.lift) + 0.5 });
    }
  }

  /** The web between the posts has caught a kick. */
  sparks({ u, w, lift }: InAir): void {
    this.particles.add(SPARK, 34, { u, w, z: lift + 0.4, vz: 1.5, spread: 7 });
  }

  /** Grass and earth fly up where a play ends. */
  tackle(at: { u: number; w: number }): void {
    this.particles.add(TURF, 16, { ...at, vz: 6, spread: 4 });
  }

  /** Somebody comes apart: bones in every direction, and they stay lying for a while. */
  scatter(at: { u: number; w: number }): void {
    this.particles.add(BONES, 22, { ...at, z: 1.5, vz: 10, spread: 6 });
  }
}
