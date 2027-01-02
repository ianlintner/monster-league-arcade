/** The wrought-iron fence around the graveyard field: bars with spear tips and two rails. */
import {
  toPicture,
  wallColumns,
  type Backdrop,
  type GroundCamera,
  type GroundView,
  type Picture,
} from '@monster-league/shared-core/stage';

const DARK = toPicture(0x000000);
const IRON = toPicture(0x242449);
const SHINE = toPicture(0x6d6d92);
const TIP = toPicture(0xb6b6db);

/** Yards: how high the far fence and those before the stands are, and from bar to bar. */
const HEIGHT = 3.1;
const TALL = 3.9;
const PITCH = 1.1;
/** Bars closer together than this many pixels would close up: far away every second one stays. */
const APART = 3.4;

/** Which bars are drawn where each takes `room` pixels: every one, every second, every fourth. */
function every(room: number): number {
  let step = 1;
  while (step < 64 && room * step < APART) step *= 2;
  return step;
}

/** One bar from its foot up, with a lit tip. */
function bar(picture: Picture, x: number, y: number, height: number): void {
  const top = y - Math.round(height);
  for (let row = top; row <= y; row++) {
    picture.dot(x, row, row < top + 3 ? TIP : (row & 3) === 0 ? SHINE : IRON);
    picture.dot(x + 1, row, DARK);
  }
  picture.dot(x - 1, top + 3, SHINE);
}

/** A fence along a side line of the field. */
export function sideFence(
  { picture, view, camera }: Backdrop,
  u: number,
  from: number,
  to: number,
) {
  // Rails first: each picture column gets the piece of rail down to where the next one starts.
  let last: number | null = null;
  wallColumns(view, camera, u, from, to, TALL, ({ x, y, scale }) => {
    const steps = last === null ? 1 : Math.max(1, Math.abs(y - last));
    last = y;
    for (const height of [0.82, 0.16]) {
      const rail = y - Math.round(TALL * height * scale);
      for (let i = 0; i < steps; i++) {
        const row = u > camera.u ? rail - i : rail + i;
        picture.dot(x, row, SHINE);
        picture.dot(x, row + 1, DARK);
      }
    }
  });
  // Pixels along the fence for each line of the picture.
  const slope = Math.hypot(1, (u - camera.u) * (view.scaleAt(1) - view.scaleAt(0)));
  eachBar(view, camera, from, to, (w, i) => {
    const foot = view.project(u, w, camera);
    if (i % every(PITCH * view.depthScaleAt(foot.y) * slope) !== 0) return;
    if (foot.x > -2 && foot.x < view.width + 2) bar(picture, foot.x, foot.y, TALL * foot.scale);
  });
}

/** A fence across the field, seen from the front, with an open gate in its middle. */
export function backFence(
  { picture, view, camera }: Backdrop,
  w: number,
  halfWidth: number,
  gate: number,
): void {
  const { y, scale } = view.project(0, w, camera);
  if (y < 0 || y - HEIGHT * scale > view.height) return;
  for (const height of [0.82, 0.16]) {
    const rail = y - Math.round(HEIGHT * height * scale);
    for (const from of [-halfWidth, gate]) {
      const left = Math.floor(view.width / 2 + (from - camera.u) * scale);
      picture.box(left, rail, Math.round((halfWidth - gate) * scale), 1, SHINE);
      picture.box(left, rail + 1, Math.round((halfWidth - gate) * scale), 1, DARK);
    }
  }
  const step = 0.62 * every(0.62 * scale);
  for (let u = -halfWidth; u <= halfWidth; u += step) {
    if (Math.abs(u) < gate) continue;
    const x = Math.floor(view.width / 2 + (u - camera.u) * scale);
    if (x > -2 && x < view.width + 2) bar(picture, x, y, HEIGHT * scale);
  }
}

/** Bars in view, far to near. */
function eachBar(
  view: GroundView,
  camera: GroundCamera,
  from: number,
  to: number,
  visit: (w: number, index: number) => void,
): void {
  const near = camera.w + view.aheadOf(view.height - 1 + TALL * view.nearScale * 1.5);
  const far = camera.w + view.ahead[view.top]! + 0.5;
  for (let i = Math.floor(Math.min(to, far) / PITCH); i * PITCH >= Math.max(from, near); i--) {
    visit(i * PITCH, i);
  }
}
