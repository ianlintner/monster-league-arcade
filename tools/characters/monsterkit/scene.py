"""Finished sprites on the ground with their shadow, and where a hand holds a ball."""

from __future__ import annotations

import numpy as np
from PIL import Image

from . import moves, view
from .rig import Rig


def shade(pic, dark):
    """Darken the ground once, on the console's eight levels, leaning to night purple."""
    level = np.round(pic[dark].astype(float) / 36.43)
    pic[dark] = np.round(np.clip(np.round(level * [0.42, 0.38, 0.5] + [0, 0, 0.55]), 0, 7) * 36.43).astype(np.uint8)


def shadow(dark, slots, anchor, at):
    """Collect one body's shadow: an oval under the feet and the outline laid down to the right."""
    h, w = dark.shape
    ys, xs = np.nonzero(slots)
    reach = max(3, round((xs.max() - xs.min() + 1) * 0.4))
    tall = max(1, round(reach * 0.34))
    yy, xx = np.mgrid[0:h, 0:w]
    dark |= ((xx - at[0] - 1) / (reach + 0.5)) ** 2 + ((yy - at[1]) / (tall + 0.5)) ** 2 < 1
    above = anchor[1] - ys
    px, py = xs - anchor[0] + at[0] + np.round(above * 0.4).astype(int), at[1] - np.round(above * 0.1).astype(int)
    ok = (above >= 0) & (px >= 0) & (px < w) & (py >= 0) & (py < h)
    dark[py[ok], px[ok]] = True


def put(pic, slots, pal, anchor, at):
    """Draw one slot picture with its feet anchor on the picture point ``at``."""
    h, w = pic.shape[:2]
    ys, xs = np.nonzero(slots)
    py, px = ys - anchor[1] + at[1], xs - anchor[0] + at[0]
    ok = (px >= 0) & (px < w) & (py >= 0) & (py < h)
    pic[py[ok], px[ok]] = pal[slots[ys[ok], xs[ok]], :3]


GRIP = (0, 1.2, -7.0)  # middle of a held ball, seen from the wrist: between the fingers
BALL = 5  # half a ball in pixels at full size, between its long and its short side
DRAWN = 2  # said of a frame that shows the ball already: under an arm or between the hands


def held_ball(st, pose, d, one, meta):
    """Where a ball in the right hand goes: ``[x, y, in front]``, its middle counted from the foot point.

    Both points are corners where four pixels meet, and the ball is judged where the game will draw it: on that
    corner, not on the spot between the pixels where the hand would have it.

    The game draws it whole, after the body or before it. The samples of the same picture say what is nearer at each
    pixel of the ball. It goes in front when nothing but the hand that holds it covers the four pixels at its middle,
    and when that gets more of its pixels right than hiding it. With nothing but the hand behind it, the fingers lie
    over it, so that it looks gripped.

    A frame that shows the ball already answers ``DRAWN``: there is nothing left to draw.
    """
    cell, b = meta["cell"], view.basis(d, st["camera"])
    joints = view.placed(Rig(st["body"]).solve(moves.seen_from(pose, view.HEADINGS[d])), b, cell, st)
    ax, ay = cell["anchor"]
    if "ball" in pose:
        x, y, _ = view.to_pixels(joints["ball"][:3, 3], b, cell)[0]
        return [round(float(x - ax)), round(float(y - ay)), DRAWN]
    hand = joints["handR"]
    x, y, close = view.to_pixels(hand[:3, :3] @ np.array(GRIP) + hand[:3, 3], b, cell)[0]
    right, down = round(float(x - ax)), round(float(y - ay))
    col, row = ax + right, ay + down
    h, w = one["part"].shape
    yy, xx = np.mgrid[0:h, 0:w] + 0.5
    dome = np.sqrt(np.maximum((BALL * meta["size"]) ** 2 - (xx - col) ** 2 - (yy - row) ** 2, 0))
    body, ahead = one["cover"] > 127, view.closeness(one["depth"], cell) - close
    holds = np.isin(one["part"], [i for i, n in enumerate(meta["parts"]) if n in ("fistR", "openR")])
    under = body & (dome > 0)
    over = under & (ahead > dome)
    grips = under & holds & (ahead > -BALL * meta["size"])  # the hand goes round it, so some of it shows on every side
    behind = under & ~over & ~grips
    if (body & ~holds & (ahead > 0))[row - 1 : row + 1, col - 1 : col + 1].any():
        front = False
    elif behind.any():
        front = (over & ~holds).sum() <= behind.sum()
    else:
        front = not (over | grips).any()
    return [right, down, int(front)]


def enlarge(pic, k):
    return Image.fromarray(np.repeat(np.repeat(pic, k, 0), k, 1))
