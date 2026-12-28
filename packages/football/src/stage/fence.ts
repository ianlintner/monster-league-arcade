/** The wrought-iron fence around the graveyard field: bars with spear tips and two rails. */
import {
  toPicture,
  wallColumns,
  type Backdrop,
  type GroundCamera,
  type GroundView,
  type Picture,
} from '@monster-league/shared-core/stage';

const DARK = toPicture(0x240024);
const IRON = toPicture(0x492449);
const SHINE = toPicture(0x6d6d92);
const TIP = toPicture(0x9292b6);

/** Yards. */
const HEIGHT = 2.5;
const PITCH = 1.1;

/** One bar from its foot up, with a lit tip. */
function bar(picture: Picture, x: number, y: number, scale: number): void {
  const top = y - Math.round(HEIGHT * scale);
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
  wallColumns(view, camera, u, from, to, HEIGHT, ({ x, y, scale }) => {
    const steps = last === null ? 1 : Math.max(1, Math.abs(y - last));
    last = y;
    for (const height of [0.82, 0.16]) {
      const rail = y - Math.round(HEIGHT * height * scale);
      for (let i = 0; i < steps; i++) {
        const row = u > camera.u ? rail - i : rail + i;
        picture.dot(x, row, SHINE);
        picture.dot(x, row + 1, DARK);
      }
    }
  });
  eachBar(view, camera, from, to, (w) => {
    const foot = view.project(u, w, camera);
    if (foot.x > -2 && foot.x < view.width + 2) bar(picture, foot.x, foot.y, foot.scale);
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
  const step = 0.62;
  for (let u = -halfWidth; u <= halfWidth; u += step) {
    if (Math.abs(u) < gate) continue;
    const x = Math.floor(view.width / 2 + (u - camera.u) * scale);
    if (x > -2 && x < view.width + 2) bar(picture, x, y, scale);
  }
}

/** Bars in view, far to near. */
function eachBar(
  view: GroundView,
  camera: GroundCamera,
  from: number,
  to: number,
  visit: (w: number) => void,
): void {
  const near = camera.w + view.aheadOf(view.height - 1 + HEIGHT * view.nearScale * 1.5);
  const far = camera.w + view.ahead[0]! + 0.5;
  for (let i = Math.floor(Math.min(to, far) / PITCH); i * PITCH >= Math.max(from, near); i--) {
    visit(i * PITCH);
  }
}
