/**
 * rinkArt — every pixel of the frozen crypt rink is drawn in code. No image
 * assets, no paid generation. World coordinates are the sim's feet; the camera
 * frame from `camera.ts` converts them to logical canvas pixels.
 *
 * The drawing is deterministic: `cracks` are generated from a fixed seed so
 * the ice looks identical on every load and in every screenshot.
 */
import type { GameObjects } from 'phaser';
import { RINK } from '../sim/types';
import { GOAL_LINE_X } from '../sim/rink';
import type { CameraFrame } from './camera';
import { worldToScreen } from './camera';
import type { Vec } from '../sim/types';

/**
 * Goal-line x for a team's net, from the sim's own geometry (rink.ts
 * GOAL_LINE_X = RINK.length / 2 - RINK.goalLine / 2 = ±95 ft): home attacks
 * the +x net, away the -x net. Every place that draws or points at a net
 * (rink art, net bulge, camera) reads this, never `RINK.length / 2`.
 */
export function goalXFor(team: 'home' | 'away' | undefined): number {
  return team === 'away' ? -GOAL_LINE_X : GOAL_LINE_X;
}

/** Monospace HUD font shared by the canvas text objects. */
export const HUD_FONT = 'monospace';

const ICE = 0x9fc4d6;
const ICE_DARK = 0x6b93aa;
const ICE_CRACK = 0x4f768c;
const BOARD = 0x24323d;
const BOARD_TOP = 0x394c59;
const RED = 0xaa3f52;
const BLUE = 0x3f7eaa;
const NET = 0xd8e3ea;
const CROWD = [0x6a3a55, 0x3c4a6b, 0x725338, 0x40584c] as const;

/** Simple deterministic PRNG (xorshift32) for ice cracks; no external state. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

export interface DrawOptions {
  /** Skip fine cracks and crowd flicker for reduced-motion / low-power frames. */
  reducedMotion: boolean;
}

/** Draw the whole rink into a single Graphics object at logical resolution. */
export function drawRink(
  g: GameObjects.Graphics,
  frame: CameraFrame,
  opts: DrawOptions,
  width: number,
  height: number,
): void {
  const halfL = RINK.length / 2;
  const halfW = RINK.width / 2;
  const tl = worldToScreen({ x: -halfL, y: -halfW }, frame);
  const br = worldToScreen({ x: halfL, y: halfW }, frame);
  const scale = width / frame.viewWidth;

  g.clear();
  g.fillStyle(0x070a10, 1).fillRect(0, 0, width, height);

  // Crowd: rows of tiny silhouettes behind the boards, lit by the two goal lamps.
  drawCrowd(g, frame, tl.x, br.x, tl.y, br.y, scale, opts.reducedMotion);

  // Boards: a thick dark wall with a pale top rail, then the ice surface.
  const bw = 2.6 * scale;
  g.fillStyle(BOARD, 1).fillRoundedRect(
    tl.x - bw,
    tl.y - bw,
    br.x - tl.x + 2 * bw,
    br.y - tl.y + 2 * bw,
    8,
  );
  g.fillStyle(BOARD_TOP, 1).fillRect(
    tl.x - bw,
    tl.y - bw,
    br.x - tl.x + 2 * bw,
    Math.max(2, 0.5 * scale),
  );
  g.fillStyle(ICE, 1).fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

  // Frozen surface: broad shading bands and a grid of fine cracks.
  const nBands = 9;
  for (let i = 0; i < nBands; i++) {
    const y = tl.y + ((br.y - tl.y) * (i + 0.5)) / nBands;
    g.fillStyle(i % 2 ? ICE_DARK : ICE, i % 2 ? 0.16 : 0.1).fillRect(
      tl.x,
      y - (br.y - tl.y) / (nBands * 2),
      br.x - tl.x,
      (br.y - tl.y) / nBands,
    );
  }
  if (!opts.reducedMotion) drawCracks(g, tl, br, scale);

  // Markings: centre line, red line, blue lines, centre circle and face-off dots.
  const line = Math.max(1, 0.5 * scale);
  g.lineStyle(line, RED, 0.9);
  g.lineBetween((tl.x + br.x) / 2, tl.y, (tl.x + br.x) / 2, br.y);
  g.lineStyle(line, BLUE, 0.85);
  for (const x of [-0.45, 0.45]) {
    const p = worldToScreen({ x: x * halfL, y: 0 }, frame).x;
    g.lineBetween(p, tl.y, p, br.y);
  }
  const centre = worldToScreen({ x: 0, y: 0 }, frame);
  g.lineStyle(line, RED, 0.85).strokeCircle(centre.x, centre.y, 12 * scale);
  for (const x of [-0.68, -0.22, 0.22, 0.68]) {
    for (const y of [-0.55, 0.55]) {
      const dot = worldToScreen({ x: x * halfL, y: y * halfW }, frame);
      g.fillStyle(RED, 0.8).fillCircle(dot.x, dot.y, Math.max(1, 0.6 * scale));
    }
  }

  // Goal creases and 3D nets at both ends, on the sim's goal lines (±95 ft).
  drawGoal(g, frame, goalXFor('away'), scale, 1);
  drawGoal(g, frame, goalXFor('home'), scale, -1);
}

function drawCrowd(
  g: GameObjects.Graphics,
  frame: CameraFrame,
  left: number,
  right: number,
  top: number,
  bottom: number,
  scale: number,
  reduced: boolean,
): void {
  const rows = reduced ? 2 : 4;
  const step = Math.max(4, 1.6 * scale);
  const rand = rng(0x60606);
  for (let r = 0; r < rows; r++) {
    const yTop = top - (r + 1) * 2.4 * scale;
    const yBot = bottom + (r + 1) * 2.4 * scale;
    for (let x = left; x < right; x += step) {
      const jitter = rand() * step * 0.4;
      const c = CROWD[(r + Math.floor(x / step)) % CROWD.length] ?? CROWD[0];
      g.fillStyle(c, 0.55 - r * 0.07);
      const h = (0.9 + rand() * 0.7) * scale;
      g.fillCircle(x + jitter, yTop, h / 2);
      g.fillRect(x + jitter - h / 2, yTop, h, h * 1.5);
      g.fillCircle(x + jitter, yBot, h / 2);
      g.fillRect(x + jitter - h / 2, yBot - h * 1.5, h, h * 1.5);
    }
  }
  // Goal lamps wash the crowd amber/crimson, at the sim's goal lines.
  for (const side of [0, 1]) {
    const p = worldToScreen({ x: side ? goalXFor('home') : goalXFor('away'), y: 0 }, frame);
    g.fillStyle(side ? 0x8bbfcb : 0xb8455a, 0.1).fillCircle(p.x, p.y, 24 * scale);
  }
}

function drawCracks(g: GameObjects.Graphics, tl: Vec, br: Vec, scale: number): void {
  const rand = rng(0x1337c0de);
  const w = br.x - tl.x;
  const h = br.y - tl.y;
  for (let i = 0; i < 90; i++) {
    let x = tl.x + rand() * w;
    let y = tl.y + rand() * h;
    const segments = 2 + Math.floor(rand() * 3);
    g.lineStyle(Math.max(0.5, 0.12 * scale), ICE_CRACK, 0.28);
    for (let s = 0; s < segments; s++) {
      const nx = x + (rand() - 0.5) * 3.4 * scale;
      const ny = y + (rand() - 0.5) * 3.4 * scale;
      g.lineBetween(x, y, nx, ny);
      x = nx;
      y = ny;
    }
  }
}

/**
 * A net with visible depth: the crease arc on the ice, two posts, a back wall
 * set behind the goal line, and mesh cross-hatching between them. `dir` = +1
 * for the left goal (facing right) and -1 for the right goal.
 */
export function drawGoal(
  g: GameObjects.Graphics,
  frame: CameraFrame,
  goalLineX: number,
  scale: number,
  dir: number,
): void {
  const depth = 3.2 * scale * dir;
  const half = RINK.netHalfWidth * scale;
  const post = worldToScreen({ x: goalLineX, y: 0 }, frame);

  // Crease arc on the ice in front of the net.
  g.lineStyle(Math.max(1, 0.35 * scale), BLUE, 0.8);
  g.beginPath();
  g.arc(
    post.x - dir * 2 * scale,
    post.y,
    RINK.creaseRadius * scale,
    -Math.PI / 2,
    Math.PI / 2,
    dir < 0,
  );
  g.strokePath();

  // Posts and crossbar (front face).
  g.lineStyle(Math.max(2, 0.85 * scale), NET, 1);
  g.lineBetween(post.x, post.y - half, post.x, post.y + half);
  g.lineBetween(post.x, post.y - half, post.x - depth, post.y - half * 1.05);
  g.lineBetween(post.x, post.y + half, post.x - depth, post.y + half * 1.05);
  g.lineBetween(post.x - depth, post.y - half * 1.05, post.x - depth, post.y + half * 1.05);

  // Mesh: shallow vertical + horizontal lines, clipped visually by the net body.
  g.lineStyle(Math.max(0.5, 0.12 * scale), NET, 0.42);
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    const x = post.x - depth * t;
    const hh = half * (1 - 0.05 * t);
    g.lineBetween(x, post.y - hh, x, post.y + hh);
  }
  for (let i = 0; i <= 6; i++) {
    const y = post.y - half + (i * half) / 3;
    g.lineBetween(post.x, y, post.x - depth, y);
  }
  // Shadow under the net sells the depth.
  g.fillStyle(0x1d2a35, 0.5).fillEllipse(
    post.x - depth / 2,
    post.y + half * 1.15,
    Math.abs(depth) + 8,
    4 * scale,
  );
}
