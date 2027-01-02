/**
 * The stage puts one frame together: ground, paint, shadows, bodies by distance, weather, badges.
 *
 * It knows nothing about a sport. An arena brings the ground, its paint, its light and the things
 * that stand around; the match brings its players on every frame.
 */
import {
  ARROW,
  BADGES,
  BADGE_COLOURS,
  FAINT,
  badgeFrame,
  type BadgeFace,
  type BadgeLetter,
} from './badges';
import { Bursts, type BurstPlace } from './burst';
import { toPicture } from './colour9';
import { Floor } from './floor';
import {
  FollowCamera,
  NO_INSETS,
  type CameraBounds,
  type FollowSettings,
  type FollowTarget,
  type Kept,
  type PictureInsets,
} from './followCamera';
import { GroundPainter } from './groundPaint';
import type { GroundPicture } from './groundPicture';
import { GroundView, type GroundCamera } from './groundView';
import { Impact, type HitSize } from './impact';
import type { LightMap } from './lightMap';
import { Particles } from './particles';
import type { Picture } from './picture';
import type { Drawing } from './pose';
import { sizeStepAt, type Kit } from './sprites';

/** A small drawing of its own next to a body whose foot is on pixel `x`, `y`. */
export type Extra = (picture: Picture, x: number, y: number, size: number) => void;

/** Anything that stands on the ground or flies above it. */
export interface Upright {
  /** Bodies that move have a name, so their size and light change calmly. */
  readonly id?: string;
  readonly u: number;
  readonly w: number;
  /** Height above the ground in ground units. */
  readonly lift?: number;
  readonly kit: Kit;
  drawing(size: number): Drawing;
  /** `body` lays the outline on the ground, `spot` is an oval, `none` for things without one. */
  readonly shadow: 'body' | 'spot' | 'none';
  /** Half the width of a `spot` as a share of the drawing's width, for things with a thin foot. */
  readonly spotReach?: number;
  /** Lies in the ground: drawn below all shadows and bodies. */
  readonly flat?: boolean;
  /** See-through, the way the era did it: every other pixel. */
  readonly ghost?: boolean;
  /** Ring on the ground under the player you control, as a picture colour. */
  readonly ring?: number;
  /** How much of the ring is lit, 0 to 1, for a player's stamina. */
  readonly ringShare?: number;
  /** The button that picks him, and what it is called on the device in use. */
  readonly badge?: BadgeLetter;
  readonly face?: BadgeFace;
  /** Its badge has no colour: a press for this one would do no good now. */
  readonly faint?: boolean;
  /** Lit by itself: the arena's light does not touch it. */
  readonly bright?: boolean;
  /** Drawn over everything else in the place: the ball and the puck are never hidden. */
  readonly onTop?: boolean;
  /** Colour of the light around something small on top while bodies stand before it. */
  readonly halo?: number;
  /** Drawn right behind and right before the body, like a stick in its hands. */
  readonly behind?: Extra;
  readonly infront?: Extra;
}

/** What the scenery gets to draw with. */
export interface Backdrop {
  readonly picture: Picture;
  readonly view: GroundView;
  readonly camera: GroundCamera;
  /** Seconds since the stage was built. */
  readonly time: number;
  /** The size step for things that stand on a picture line. */
  readonly sizeAt: (row: number) => number;
}

export interface Arena {
  /** The ground, or how to make it for the view it is seen in. */
  readonly ground: GroundPicture | ((view: GroundView) => GroundPicture);
  readonly light: LightMap;
  readonly bounds: CameraBounds;
  /** Things that stand still. */
  readonly props: readonly Upright[];
  /** Colour table of the bare ground; may be another one on every frame. */
  readonly groundColours: Uint32Array;
  /** Shiny ground, like ice: the colour table for the mirror image of a body. */
  readonly mirror?: Uint32Array;
  /** Lines and marks on the ground. */
  paint(painter: GroundPainter, floor: Floor, camera: GroundCamera): void;
  /** What stands behind every player: stands, walls, the sky beyond the far end. */
  backdrop?(scene: Backdrop): void;
  /** What stands in front of every player, like the near boards of a rink. */
  foreground?(scene: Backdrop): void;
}

/** How a sport is looked at: the same for every size of picture, or made to measure. */
export type Lens = EvenLens | MadeLens;

interface EvenLens {
  readonly nearScale: { readonly landscape: number; readonly portrait: number };
  readonly tilt: { readonly landscape: number; readonly portrait: number };
  readonly farRatio: number;
  readonly follow: FollowSettings;
}

export interface MadeLens {
  view(width: number, height: number): GroundView;
  readonly follow: FollowSettings;
  /** Shares of the scale where the action rests, below which the next smaller drawing is used. */
  readonly borders: readonly number[];
}

function viewOf(lens: Lens, width: number, height: number): GroundView {
  if ('view' in lens) return lens.view(width, height);
  const shape = height > width ? 'portrait' : 'landscape';
  const [nearScale, tilt] = [lens.nearScale[shape], lens.tilt[shape]];
  return new GroundView({ width, height, nearScale, tilt, farRatio: lens.farRatio });
}

/** Something else that is drawn into the frame. */
export type Layer = (picture: Picture, camera: GroundCamera) => void;

interface Placed {
  item: Upright;
  x: number;
  /** Foot on the ground, and where the drawing's foot goes when it is in the air. */
  groundY: number;
  y: number;
  size: number;
  band: number;
  drawing: Drawing;
}

/** Whether nearer bodies cover a good part of the ring under body `i`. `placed` runs far to near. */
function hidden(placed: readonly Placed[], i: number): boolean {
  const { x, groundY, drawing } = placed[i]!;
  const reach = Math.round(drawing.frame.height * 0.52);
  const covered = new Set<number>();
  for (const { item, drawing: other, x: at, groundY: foot } of placed.slice(i + 1)) {
    if (item.shadow !== 'body' || foot - groundY > other.frame.height * 0.8) continue;
    const half = other.frame.width >> 1;
    for (let dx = Math.max(-reach, at - half - x); dx <= Math.min(reach, at + half - x); dx++) {
      covered.add(dx);
    }
  }
  return covered.size > reach * 0.9;
}

/**
 * Who is piled on somebody with a ring: they are drawn one step darker, so that he and the ball win.
 * A pile is a matter of what overlaps in the picture, not of places on the field.
 */
function piledOn(placed: readonly Placed[]): boolean[] {
  const marked = placed.filter(({ item }) => item.ring !== undefined && item.shadow === 'body');
  return placed.map(({ item, x, groundY, drawing: { frame } }) => {
    if (item.ring !== undefined || item.onTop || item.shadow !== 'body') return false;
    return marked.some(
      (him) =>
        Math.abs(x - him.x) < (frame.width + him.drawing.frame.width) * PILE.wide &&
        Math.abs(groundY - him.groundY) < him.drawing.frame.height * PILE.deep,
    );
  });
}
/** So near, as shares of their widths and of his height, bodies are on each other. */
const PILE = { wide: 0.36, deep: 0.55 };

/** Whether a body stands before something small, so it is one of many colours in a pile. */
const inPile = (placed: readonly Placed[], { x, y, groundY }: Placed): boolean =>
  placed.some(({ item, drawing: { frame }, x: at, y: foot, groundY: ground }) => {
    if (item.shadow !== 'body' || ground <= groundY) return false;
    return Math.abs(x - at) <= frame.width >> 1 && y > foot - frame.footY;
  });
/** Half the width of the light around it, in pixels. */
const HALO = 10;

/** The colour that marks a body: its ring, or that of its letter. */
const markOf = ({ ring, badge, faint }: Upright): number | undefined =>
  ring ?? (badge && !faint ? BADGE_COLOURS[badge] : undefined);

/** Rings on the ground: under you, and under whoever has the ball or the puck when it is not you. */
export const RINGS = {
  you: toPicture(0x24ffff),
  /** The second player on the same screen. */
  other: toPicture(0xff6ddb),
  carrier: toPicture(0xffdb00),
} as const;
export const RING_EDGE = toPicture(0x002449);
/** Bodies this far below the picture can still show their heads. */
const BELOW = 90;
const BESIDE = 60;

export class Stage {
  readonly arena: Arena;
  readonly particles = new Particles();
  readonly impact = new Impact();
  readonly bursts = new Bursts();
  picture!: Picture;
  view!: GroundView;
  floor!: Floor;
  follow!: FollowCamera;
  /** Seconds since the stage was built; stands still during a hit. */
  time = 0;
  private painter!: GroundPainter;
  private insets: PictureInsets = NO_INSETS;
  private readonly lens: Lens;
  /** Size step and light band each moving body had, by name. */
  private readonly seen = new Map<string, { size: number; band: number }>();

  constructor(arena: Arena, lens: Lens) {
    this.arena = arena;
    this.lens = lens;
  }

  /** Use a new picture. `insets` are the parts the interface and touch controls cover. */
  resize(picture: Picture, insets: PictureInsets = NO_INSETS): void {
    const before = this.view;
    this.picture = picture;
    this.insets = insets;
    if (picture.width !== before?.width || picture.height !== before.height) {
      const { ground } = this.arena;
      this.view = viewOf(this.lens, picture.width, picture.height);
      this.floor = new Floor(this.view, typeof ground === 'function' ? ground(this.view) : ground);
    }
    this.painter = new GroundPainter(this.floor);
    if (this.follow) this.follow.resize(this.view, insets);
    else this.follow = new FollowCamera(this.view, this.arena.bounds, this.lens.follow, insets);
  }

  /** The camera of this frame, shake included. */
  get camera(): GroundCamera {
    const { u, w } = this.follow.camera;
    const { x, y } = this.impact.offset;
    return { u: u + x / this.view.nearScale, w: w + y / this.view.nearDepth };
  }

  /** Let time pass. Returns the time that passes on the field: none while a hit holds it. */
  pass(dt: number): number {
    const field = this.impact.pass(dt);
    this.time += field;
    return field;
  }

  /** Two bodies hit: a flash where they meet, and the picture holds and shakes. */
  hit(size: HitSize, at: BurstPlace): void {
    this.impact.hit(size);
    if (!this.impact.reducedMotion) this.bursts.add(at);
  }

  /** Move camera and weather after the match has moved. `keep`, the ball, never leaves the view. */
  move(dt: number, target: FollowTarget, keep?: Kept): void {
    this.follow.update(target, dt, keep);
    this.particles.update(dt);
    this.bursts.update(dt);
  }

  /**
   * Draw the frame. `under` runs between the painted ground and the shadows, `over` after all that
   * stands or flies in the place. The ball comes last, so words that `over` writes cannot hide it.
   */
  draw(bodies: readonly Upright[], under?: Layer, over?: Layer): void {
    const { picture, view, floor, arena } = this;
    const camera = this.camera;
    floor.draw(picture.pixels, camera, arena.groundColours);
    this.painter.begin(picture.pixels, camera);
    arena.paint(this.painter, floor, camera);
    under?.(picture, camera);
    const action = this.actionScale;
    const sizeAt = (row: number): number => this.sizeOf(view.scaleAt(row) / action);
    const scene: Backdrop = { picture, view, camera, time: this.time, sizeAt };
    arena.backdrop?.(scene);

    const placed = this.place(bodies, camera, action);
    for (const { item, drawing, x, y, band } of placed) {
      if (item.flat) picture.sprite(drawing.frame, x, y, item.kit.bands[band]!, drawing.flip);
    }
    if (arena.mirror) {
      for (const { item, drawing, x, groundY } of placed) {
        if (item.shadow !== 'body') continue;
        picture.mirror(drawing.frame, x, groundY, arena.mirror, drawing.flip);
      }
    }
    for (const { item, drawing, x, groundY } of placed) {
      if (item.shadow === 'body') picture.castShadow(drawing.frame, x, groundY, drawing.flip);
      else if (item.shadow === 'spot') {
        const reach = Math.max(1, Math.round(drawing.frame.width * (item.spotReach ?? 0.45)));
        picture.ovalShadow(x, groundY, reach, Math.max(1, Math.round(reach * 0.35)));
      }
    }
    picture.settleShadows();
    for (const { item, drawing, x, groundY } of placed) {
      if (item.ring === undefined) continue;
      const reach = Math.round(drawing.frame.height * 0.52);
      picture.ring(x, groundY, reach, item.ring, RING_EDGE, item.ringShare);
    }
    const body = ({ item, drawing, x, y, size, band }: Placed): void => {
      if (item.flat) return;
      item.behind?.(picture, x, y, size);
      picture.sprite(drawing.frame, x, y, item.kit.bands[band]!, drawing.flip, item.ghost);
      item.infront?.(picture, x, y, size);
    };
    const dimmed = piledOn(placed);
    placed.forEach((one, i) => {
      // one shade darker, but never the darkest one: that would turn him into a shadow
      const band = dimmed[i] ? Math.max(Math.min(one.band, 1), one.band - 1) : one.band;
      if (!one.item.onTop) body({ ...one, band });
    });
    // Whoever has a ring or a letter and is buried in a pile shows through it as an outline.
    const buried = placed.map(({ item }, i) => markOf(item) !== undefined && hidden(placed, i));
    placed.forEach(({ item, drawing, x, y }, i) => {
      if (buried[i]) picture.outline(drawing.frame, x, y, markOf(item)!, drawing.flip);
    });
    this.particles.draw(picture, view, camera);
    this.bursts.draw(picture, view, camera);
    arena.foreground?.(scene);
    const bob = Math.sin(this.time * 6) > 0 ? 1 : 0;
    placed.forEach(({ item, drawing, x, y }, i) => {
      const above = y - drawing.frame.footY - 3 - bob;
      if (item.badge) {
        const { badge, face = { label: badge } } = item;
        const kit = item.faint ? FAINT : BADGES[badge];
        picture.sprite(badgeFrame(face), x, above, kit.bands[2]!);
      } else if (buried[i]) {
        picture.sprite(ARROW, x, above, Uint32Array.of(0, RING_EDGE, item.ring!));
      }
    });
    over?.(picture, camera);
    // The ball and the puck come last: no letter, no message, no flash and no wall hides them.
    for (const one of placed) {
      const { item, x, y } = one;
      if (!item.onTop) continue;
      if (item.halo !== undefined && inPile(placed, one)) {
        picture.ring(x, y - 2, HALO, item.halo, RING_EDGE);
      }
      body(one);
    }
  }

  /** Pixels per ground unit where the action rests: bodies there have their largest drawing. */
  get actionScale(): number {
    const { top, bottom } = this.insets;
    const free = this.view.height - top - bottom;
    return this.view.scaleAt(top + this.lens.follow.anchor * free);
  }

  private sizeOf(ratio: number, before?: number): number {
    return sizeStepAt(ratio, before, 'borders' in this.lens ? this.lens.borders : undefined);
  }

  /** Everything in view, far to near. */
  private place(bodies: readonly Upright[], camera: GroundCamera, action: number): Placed[] {
    const { view, floor } = this;
    const placed: Placed[] = [];
    const add = (item: Upright): void => {
      const foot = floor.stand(item.u, item.w, camera);
      if (foot.y < 0 || foot.y > view.height + BELOW) return;
      if (foot.x < -BESIDE || foot.x > view.width + BESIDE) return;
      const before = item.id === undefined ? undefined : this.seen.get(item.id);
      const size = this.sizeOf(foot.scale / action, before?.size);
      const band = item.bright ? 2 : this.arena.light.bandAt(item.u, item.w, before?.band);
      if (item.id !== undefined) this.seen.set(item.id, { size, band });
      placed.push({
        item,
        size,
        band,
        x: foot.x,
        groundY: foot.y,
        y: foot.y - Math.round((item.lift ?? 0) * foot.scale),
        drawing: item.drawing(size),
      });
    };
    this.arena.props.forEach(add);
    bodies.forEach(add);
    // Far bodies first; on the same line the one further left, so pairs never swap back and forth.
    return placed.sort((a, b) => b.item.w - a.item.w || a.item.u - b.item.u);
  }
}
