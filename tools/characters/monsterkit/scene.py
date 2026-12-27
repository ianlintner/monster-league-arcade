"""Finished sprites on the ground with their shadow, and where a hand holds a ball."""

from __future__ import annotations

import numpy as np
from PIL import Image

from . import moves, preview, view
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


GRIP = (0, 1.8, -4.4)  # middle of a held ball, seen from the wrist


def hand_at(cid, move, f, d, size, at, side="R", st=None):
    """Picture position of a hand when the sprite's feet stand on ``at``, and whether it is in front."""
    st = st or preview.settings(cid)
    joints = Rig(st["body"]).solve(moves.seen_from(moves.clip(move, st)[f]["pose"], view.HEADINGS[d]))
    cell, basis = view.cell(st, size), view.basis(d, st["camera"])
    m = joints["hand" + side]
    p = view.to_pixels(m[:3, :3] @ np.array(GRIP) + m[:3, 3], basis, cell)[0]
    chest = view.to_pixels(joints["chest"][:3, 3], basis, cell)[0]
    return p[0] - cell["anchor"][0] + at[0], p[1] - cell["anchor"][1] + at[1], p[2] > chest[2] - 4 * size


def enlarge(pic, k):
    return Image.fromarray(np.repeat(np.repeat(pic, k, 0), k, 1))
