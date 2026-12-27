"""Puts finished sprites on a picture of the field, the way the game will show them."""

from __future__ import annotations

import numpy as np
from PIL import Image

from . import moves, preview, view
from .rig import Rig

def plate(path, width=480, height=270):
    """A painted field brought down to the game's own grid."""
    return np.array(Image.open(path).convert("RGB").resize((width, height), Image.BOX))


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
BALL = [(36, 0, 36), (109, 36, 0), (182, 73, 36), (219, 109, 36), (255, 219, 182)]


def ball(pic, x, y, angle=35, long=4.4, thick=2.7):
    """A small football, so review pictures show how a hand holds it. The game draws its own."""
    h, w = pic.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    c, s = np.cos(np.radians(angle)), np.sin(np.radians(angle))
    u, v = (xx + 0.5 - x) * c - (yy + 0.5 - y) * s, (xx + 0.5 - x) * s + (yy + 0.5 - y) * c
    d = np.abs(u / long) ** 1.6 + (v / thick) ** 2
    body = d < 1
    pic[d < 1.75] = BALL[0]
    light = -(xx + 0.5 - x) * 0.5 - (yy + 0.5 - y) * 0.8
    for k, t in ((1, -9), (2, -0.9), (3, 1.2)):
        pic[body & (light > t)] = BALL[k]
    pic[body & (np.abs(v + 0.5) < 0.55) & (np.abs(u) < 1.6) & (np.floor(u).astype(int) % 2 == 0)] = BALL[4]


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


def hand_at(cid, move, f, d, size, at, side="R", st=None):
    """Picture position of a hand when the sprite's feet stand on ``at``, and whether it is in front."""
    st = st or preview.settings(cid)
    joints = Rig(st["body"]).solve(moves.seen_from(moves.clip(move, st)[f]["pose"], view.HEADINGS[d]))
    cell, basis = view.cell(st, size), view.basis(d, st["camera"])
    m = joints["hand" + side]
    p = view.to_pixels(m[:3, :3] @ np.array(GRIP) + m[:3, 3], basis, cell)[0]
    chest = view.to_pixels(joints["chest"][:3, 3], basis, cell)[0]
    return p[0] - cell["anchor"][0] + at[0], p[1] - cell["anchor"][1] + at[1], p[2] > chest[2] - 4 * size


def stage(pic, cast, actors):
    """Actors are ``(character, move, frame, direction, size, x, y[, "ball"])``; far ones are drawn first."""
    actors = sorted(actors, key=lambda a: a[6])
    dark = np.zeros(pic.shape[:2], bool)
    for cid, move, f, d, size, x, y, *_ in actors:
        slots, _, anchor = cast.frame(cid, move, f, d, size)
        shadow(dark, slots, anchor, (x, y - 1))
    shade(pic, dark)
    for cid, move, f, d, size, x, y, *held in actors:
        slots, pal, anchor = cast.frame(cid, move, f, d, size)
        hx, hy, front = hand_at(cid, move, f, d, size, (x, y)) if held else (0, 0, True)
        if held and not front:
            ball(pic, hx, hy, long=4.4 * size, thick=2.7 * size)
        put(pic, slots, pal, anchor, (x, y))
        if held and front:
            ball(pic, hx, hy, long=4.4 * size, thick=2.7 * size)
    return pic


def enlarge(pic, k):
    return Image.fromarray(np.repeat(np.repeat(pic, k, 0), k, 1))
