"""Trunks: rib cage or barrel, jersey, number, shoulder pads, hips. Chest frame starts at the waist."""

from __future__ import annotations

import numpy as np

from .rig import rx, ry
from .shapes import block, ellipsoid, loft, tube

DIGITS = {
    "0": "111101101101111",
    "1": "110010010010111",
    "2": "111001111100111",
    "3": "111001111001111",
    "4": "101101111001001",
    "5": "111100111001111",
    "6": "111100111101111",
    "7": "111001001010010",
    "8": "111101111101111",
    "9": "111101111001111",
}


def number_mask(text, cell, top, flip):
    """Which points of a chest or back belong to the number. ``flip`` is for the front."""
    cw, ch = cell
    cols = len(text) * 4 - 1

    def hit(x, y, z):
        u = (-x if flip else x) + cols * cw / 2
        c = np.floor(u / cw).astype(int)
        r = np.floor((top - z) / ch).astype(int)
        ok = (c >= 0) & (c < cols) & (r >= 0) & (r < 5) & (c % 4 != 3)
        c, r = np.clip(c, 0, cols - 1), np.clip(r, 0, 4)
        bits = np.array([[b == "1" for b in DIGITS[t]] for t in text])
        return ok & bits[c // 4, r * 3 + np.minimum(c % 4, 2)]

    return hit


def saw(a, teeth, seed=0.0):
    """Uneven zigzag from 0 to 1 around the body, for torn hems."""
    t = a / (2 * np.pi) * teeth
    big = 2 * np.abs(t - np.floor(t + 0.5))
    small = 2 * np.abs(t * 0.5 + seed - np.floor(t * 0.5 + seed + 0.5))
    return 0.65 * big + 0.35 * small


def build_torso(look, number):
    t = look["torso"]
    parts = {"ribs": rib_cage, "barrel": barrel}[t["type"]](t)
    parts += jersey(t, number)
    parts += pads(look["pads"])
    parts += hips(look["hips"])
    return parts


def rib_cage(t):
    """Black hollow, a stack of vertebrae and ribs that wrap round to a breastbone."""
    k = t["ribs"]
    parts = [("chest", "hollow", loft(k["hollow"], "dark", 40, 5))]
    parts.append(("chest", "spine", tube([(0, k["spineY"], -4), (0, k["spineY"], 13)], 1.0, "dark", 12)))
    n = k["vertebrae"]
    for i in range(n):
        z = -3.0 + i * k["step"]
        m = block((k["spineW"], 2.2, k["step"] * 0.86), "bone", 3.0, (28, 16)).move(0, k["spineY"] - 0.2, z)
        parts.append(("chest" if z > 0 else "belly", "spine", m))
    for i, (z, wx, wy) in enumerate(k["rows"]):
        for s in (-1, 1):
            a = np.linspace(-0.45 * np.pi, 0.46 * np.pi, 26)
            u = (a - a[0]) / (a[-1] - a[0])  # 0 at the spine, 1 at the breastbone
            fall = np.interp(u, [0, 0.12, 0.5, 1.0], [0, 0, k["fall"][0], k["fall"][1]])
            pts = np.stack([s * np.cos(a) * wx, np.sin(a) * wy + 0.2, z - fall], 1)
            parts.append(("chest", f"rib{i}", tube(pts, k["thick"], "bone", 12)))
    top, low = k["breast"]
    parts.append(
        (
            "chest",
            "breast",
            tube(
                [(0, k["rows"][0][2] + 0.4, top), (0, k["rows"][-1][2] + 0.5, low)],
                k.get("breastThick", 1.0),
                "bone",
                12,
            ),
        )
    )
    return parts


def barrel(t):
    """One heavy sack of a body: belly forward, hump behind. The skin shows where the shirt ends."""
    return [("chest", "belly", loft(t["body"], "skin", 72, 7))]


def jersey(t, number):
    j = t["jersey"]
    m = loft(j["rings"], "cloth", 144, 14)
    hem, rag, teeth = j["hem"], j["ragged"], j["teeth"]
    arch = {1: j.get("archFront", (0, 1)), -1: j.get("archBack", (0, 1))}  # how far it is torn open

    def under(x, y, z):
        rise, wide = (np.where(y > 0, arch[1][i], arch[-1][i]) for i in (0, 1))
        return z < hem + rag * saw(np.arctan2(y, x), teeth, 0.3) + rise * np.exp(-((x / wide) ** 4))

    lining = loft([(z, a * 0.93, b * 0.93, *rest) for z, a, b, *rest in j["rings"]], "dark", 48, 8)
    m.cut(under)
    lining.cut(under)
    for f in j.get("folds", []):
        m.paint("fold", _fold(f))
    if number:
        for side, flip in (("back", False), ("front", True)):
            p = j.get(side)
            if not p:
                continue
            mask = number_mask(number, p["cell"], p["top"], flip)
            facing = (lambda y: y > 0) if flip else (lambda y: y < 0)
            m.paint("number", lambda x, y, z: facing(y) & mask(x, y, z))
    parts = [("chest", "jersey", m), ("chest", "lining", lining)]
    if j.get("collar"):
        z, cx, cy, thick = j["collar"]
        a = np.linspace(0, 2 * np.pi, 40)
        parts.append(
            (
                "chest",
                "collar",
                tube(
                    np.stack([cx * np.cos(a), cy * np.sin(a) + j.get("collarY", 0), np.full_like(a, z)], 1),
                    thick,
                    "trim",
                    10,
                ),
            )
        )
    return parts


def _fold(f):
    """A crease: a slanted dark line, given as start and end (x, z) and which side it is on."""
    (x0, z0), (x1, z1), width, side = f

    def hit(x, y, z):
        d = np.array([x1 - x0, z1 - z0])
        t = np.clip(((x - x0) * d[0] + (z - z0) * d[1]) / (d @ d), 0, 1)
        dist = np.hypot(x - x0 - t * d[0], z - z0 - t * d[1])
        return (y * side > 0) & (dist < width * (1 - 0.6 * t))

    return hit


def pads(p):
    """Shoulder pads: the biggest shapes on the body, so they carry the light."""
    parts = []
    for name, s in (("R", 1), ("L", -1)):
        k = {**p, **p.get(name, {})}
        square = k.get("square", (2.3, 2.2))
        m = ellipsoid(k["size"], "kit", square, (120, 60))
        inner = ellipsoid([v * 0.92 for v in k["size"]], "dark", square, (40, 24))
        low = -k["size"][2] * k["cut"]
        rag = k.get("ragged", 0)

        def under(x, y, z, low=low, rag=rag, k=k):
            return z < low + rag * saw(np.arctan2(y, x), k.get("teeth", 7), 0.2)

        m.cut(under)
        inner.cut(under)
        edge = k.get("edge", 0)
        if edge:
            m.paint(k.get("edgeLabel", "trim"), lambda x, y, z: z < low + edge)
        for h, tone in k.get("seams", []):  # the dome is made of plates: a dark line, light under it
            m.paint(tone, lambda x, y, z, h=h: abs(z - h) < 0.36)
        for c in k.get("cracks", []):
            m.paint("dark", _crack(c, s))
        for h in k.get("holes", []):
            m.paint(
                h[4],
                lambda x, y, z, h=h: (
                    ((s * x - h[0]) ** 2 + (y - h[1]) ** 2 + (z - h[2]) ** 2)
                    < (h[3] * (1 + 0.3 * np.sin(5 * np.arctan2(z - h[2], y - h[1])))) ** 2
                ),
            )
        for u in k.get("scuffs", []):
            m.paint(u[5] if len(u) > 5 else "lite", _stroke(u, s))
        skirt = _skirt(k) if k.get("skirt") else []
        for q in (m, inner, *skirt):
            q.turn(rx(k.get("pitch", 0)) @ ry(s * k["slope"])).move(s * k["offset"][0], k["offset"][1], k["offset"][2])
        parts += [("pad" + name, "pad" + name, m), ("pad" + name, "padIn", inner)]
        parts += [("pad" + name, "skirt" + name if i == 0 else "padIn", q) for i, q in enumerate(skirt)]
    if p.get("yoke"):
        y = p["yoke"]
        parts.append(("chest", "yoke", ellipsoid(y["size"], "kit", (2.6, 2.4), (72, 36)).move(*y["at"])))
    return parts


def _skirt(k):
    """Second layer under the dome: a short flared sleeve with its own pale hem."""
    v = k["skirt"]
    x, y = k["size"][0] * v["wide"], k["size"][1] * v["wide"]
    top, low = v["top"], v["low"]
    m = loft(
        [(top, x * 0.86, y * 0.86), ((top + low) / 2, x * 0.95, y * 0.95), (low, x * 1.04, y * 1.04)],
        "kit",
        110,
        8,
        square=v.get("square", 2.3),
        caps=False,
    )
    m.paint(v.get("hemLabel", "trim"), lambda a, b, c: c < low + v["hem"])
    lining = loft(
        [(top, x * 0.8, y * 0.8), (low + 0.3, x * 0.96, y * 0.96)], "dark", 48, 3, square=v.get("square", 2.3)
    )
    return [m, lining]


def _stroke(u, s):
    """A scratch or a scuff: a short slanted stroke seen from outside, given in dome angles."""
    a0, h0, length, slope, width = u[:5]

    def hit(x, y, z):
        a = np.degrees(np.arctan2(y, s * x)) - a0
        t = np.clip(a / length, 0, 1)
        return (a > 0) & (a < length) & (np.abs(z - h0 - slope * a) < width * (1 - 0.7 * np.abs(2 * t - 1)))

    return hit


def _crack(c, s):
    x0, z0, length, slope = c

    def hit(x, y, z):
        u = s * x - x0
        zig = 0.7 * (2 * np.abs(u * 0.6 - np.floor(u * 0.6 + 0.5)) - 0.5)
        return (np.abs(z - z0 - slope * u - zig) < 0.4) & (u > 0) & (u < length)

    return hit


def hips(h):
    """Pants down to the leg, a seat with two halves, a belt with a buckle."""
    parts = [("pelvis", "hips", ellipsoid(h["size"], h["label"], (2.4, 2.3), (72, 36)).move(*h.get("at", (0, 0, 0))))]
    if h.get("seat"):
        x, y, z, r = h["seat"]
        for s in (-1, 1):
            half = ellipsoid(r, h["label"], (2.2, 2.2), (72, 40)).move(s * x, y, z)
            half.paint("dark", lambda px, py, pz: (abs(px) < h.get("crease", 0.0)) & (py < 0))
            parts.append(("pelvis", "seat" + "RL"[s < 0], half))
    b = h["belt"]
    parts.append(
        (
            "pelvis",
            "belt",
            loft(
                [(b["z"] - b["h"] / 2, b["rx"], b["ry"]), (b["z"] + b["h"] / 2, b["rx"], b["ry"])],
                b["label"],
                64,
                2,
                square=2.5,
            ),
        )
    )
    if b.get("buckle"):
        parts.append(
            ("pelvis", "buckle", block((b["buckle"], 1.2, b["h"] * 1.3), "metal", 5, (20, 12)).move(0, b["ry"], b["z"]))
        )
    return parts
