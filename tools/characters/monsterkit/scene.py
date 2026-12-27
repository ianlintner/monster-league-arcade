"""Puts finished sprites on a picture of the field, the way the game will show them."""

from __future__ import annotations

import numpy as np
from PIL import Image

from . import preview, view

SHADOW = (18, 14, 26)


def plate(path, width=480, height=270):
    """A painted field brought down to the game's own grid."""
    return np.array(Image.open(path).convert("RGB").resize((width, height), Image.BOX))


def shadow(pic, x, y, rx, ry, tone=SHADOW):
    """Flat dark patch under the feet with a stepped edge."""
    h, w = pic.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    inside = ((xx + 0.5 - x) / rx) ** 2 + ((yy + 0.5 - y) / ry) ** 2 < 1
    pic[inside] = tone


def put(pic, slots, pal, anchor, at):
    """Draw one slot picture with its feet anchor on the picture point ``at``."""
    h, w = pic.shape[:2]
    ys, xs = np.nonzero(slots)
    py, px = ys - anchor[1] + at[1], xs - anchor[0] + at[0]
    ok = (px >= 0) & (px < w) & (py >= 0) & (py < h)
    pic[py[ok], px[ok]] = pal[slots[ys[ok], xs[ok]], :3]


class Cast:
    """Loads finished frames once and hands them out by name."""

    def __init__(self, kit="home"):
        self.kit, self.cache = kit, {}

    def frame(self, cid, move, f, d, size=1.0):
        key = (cid, move, size)
        if key not in self.cache:
            st = preview.settings(cid)
            a, meta = preview.finished(cid, move, size, st)
            self.cache[key] = a, meta, preview.colours(st, self.kit), st
        a, meta, pal, st = self.cache[key]
        return a[f % len(a), meta["dirs"].index(d)], pal, view.cell(st, size)["anchor"]


def stage(pic, cast, actors):
    """Actors are ``(character, move, frame, direction, size, x, y)``; the far ones are drawn first."""
    actors = sorted(actors, key=lambda a: a[6])
    for cid, move, f, d, size, x, y in actors:
        wide = {"skeleton-qb": 17, "zombie-lineman": 22}.get(cid, 18) * size
        shadow(pic, x, y - 1, wide, wide * 0.3)
    for cid, move, f, d, size, x, y in actors:
        slots, pal, anchor = cast.frame(cid, move, f, d, size)
        put(pic, slots, pal, anchor, (x, y))
    return pic


def enlarge(pic, k):
    return Image.fromarray(np.repeat(np.repeat(pic, k, 0), k, 1))
