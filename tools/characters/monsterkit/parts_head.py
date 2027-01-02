"""Heads: helmets, faces and what grows out of them. Head frame: origin at the neck, face to +Y."""

from __future__ import annotations

import numpy as np

from .rig import rx, ry, rz
from .shapes import block, ellipsoid, loft, spike, tube


def build_head(look):
    """Parts of the head as ``(joint, name, mesh)``."""
    h = look["head"]
    parts = helmet(h) if h.get("helmet") else crown(h)
    parts += {"skull": skull, "zombie": zombie}[h["face"]](h)
    parts += [("head", "neck", loft([(-3.2, *h["neck"]), (2.2, *h["neck"])], h["neckLabel"], 24, 4))]
    return parts


def crown(h):
    """The dome of a bare head. It carries the name of the face, so no line is drawn where the two meet."""
    k = h["crown"]
    name = {"skull": "skull", "zombie": "face"}[h["face"]]
    dome = ellipsoid(k["size"], k["label"], k["square"], (120, 72)).move(*k["centre"])
    return [("head", name, dome.cut(lambda x, y, z: z < k["low"]))]


def helmet(h):
    k = h["helmet"]
    cx, cy, cz = k["centre"]
    r = np.array(k["size"], float)
    square = k.get("square", (2.35, 2.25))
    label = k.get("label", "kit")
    shell = ellipsoid(r, label, square, (120, 72)).move(cx, cy, cz)
    brow, open_x, open_y, chin = k["brow"], k["openX"], k["openY"], k["chin"]

    def face_hole(x, y, z):
        cheek = open_y + 0.9 * np.clip((cz - z) / r[2], 0, 1)
        return (y > cheek) & (z < cz + brow) & (np.abs(x) < open_x)

    def below(x, y, z):
        return z < cz - chin

    dent = k.get("dent")
    if dent:
        shell.warp(lambda x, y, z: _dent(x, y, z, dent))
    shell.cut(face_hole).cut(below)
    ear = k.get("ear", 0.85)
    shell.paint("dark", lambda x, y, z: (abs(x) > r[0] * 0.8) & ((y - cy + 0.2) ** 2 + (z - cz + 1.4) ** 2 < ear**2))
    stripe = k.get("stripe", 0)
    if stripe:
        shell.paint(k.get("stripeLabel", "trim"), lambda x, y, z: (abs(x) < stripe) & (z > cz - 1.0))
    if k.get("hem"):
        shell.paint(k["hem"][1], lambda x, y, z: z < cz - chin + k["hem"][0])
    if dent:
        _cracks(shell, dent)
    for x, y, z, rx_, rz_, label in k.get("marks", []):
        shell.paint(
            label,
            lambda a, b, c, x=x, y=y, z=z, u=rx_, v=rz_: (
                ((a - x) / u) ** 2 + ((b - y) / u) ** 2 + ((c - z) / v) ** 2 < 1
            ),
        )
    inner = ellipsoid(r * 0.9, "dark", square, (48, 28)).move(cx, cy, cz)
    inner.cut(face_hole).cut(below)
    rim = _rim(k, r, (cx, cy, cz))
    parts = [("head", "helmet", shell), ("head", "helmetIn", inner)]
    parts += [("head", "helmet", m) for m in rim]
    parts += spikes(k, r, (cx, cy, cz))
    parts += face_guard(k, r, (cx, cy, cz))
    return parts


def _rim(k, r, c):
    """A thick lip above the eyes, so the brow throws a clear dark line on the face."""
    a = np.linspace(-1, 1, 15)
    x = a * min(k["openX"] + 0.2, 0.86 * r[0])  # never wider than the head itself
    y = c[1] + r[1] * np.sqrt(np.clip(1 - (x / r[0]) ** 2 - (k["brow"] / r[2]) ** 2, 0.02, 1))
    pts = np.stack([x, y - 0.1, np.full_like(x, c[2] + k["brow"])], 1)
    return [tube(pts, k.get("lip", 0.7), k.get("label", "kit"))]


def spikes(k, r, c):
    out = []
    for i, deg in enumerate(k.get("spikes", [])):
        t = np.radians(deg)
        d = np.array([0, np.cos(t), np.sin(t)])
        foot = np.array([0, d[1] * r[1], d[2] * r[2]]) * 0.95 + c
        lean = k.get("spikeSplay", 0) * (1 if i % 2 else -1)
        size = k["spikeSize"]
        grow = 1 - k.get("spikeTaper", 0.1) * abs(i - k.get("spikeTop", (len(k["spikes"]) - 1) / 2))
        tooth = spike(
            foot,
            ry(lean) @ d,
            size[0],
            size[1] * grow,
            "spike",
            seg=k.get("spikeSides", 20),
            bend=k.get("spikeBend", 0.22),
        )
        tooth.smooth = k.get("spikeSides", 20) > 8
        out.append(("head", f"spike{i}", tooth))
    return out


def face_guard(k, r, c):
    out = []
    for i, bar in enumerate(k.get("bars", [])):
        a = np.linspace(-1, 1, 25)
        if bar.get("broken"):
            a = np.linspace(-1, bar["broken"], 20)
        w = r[0] * 0.93
        x = np.sin(a * np.pi / 2) * w
        y = c[1] + 0.6 + (bar["reach"]) * np.cos(a * np.pi / 2) ** 0.8
        z = c[2] + bar["z"] + bar.get("droop", 0) * np.cos(a * np.pi / 2)
        out.append(("head", f"bar{i}", tube(np.stack([x, y, z], 1), k.get("barSize", 0.6), "metal", 10)))
    if k.get("post"):
        z0, z1 = k["post"]
        y = c[1] + 0.6 + k["bars"][0]["reach"]
        out.append(("head", "bar0", tube([(0, y, c[2] + z0), (0, y, c[2] + z1)], k.get("barSize", 0.6), "metal", 10)))
    return out


def _dent(x, y, z, d):
    p = np.array(d["at"], float)
    dist = np.sqrt((x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2)
    push = np.clip(1 - dist / d["radius"], 0, 1) ** 0.7 * d["depth"]
    n = p / np.linalg.norm(p - [0, 0, d["mid"]])
    n = np.array([p[0], p[1], p[2] - d["mid"]])
    n = n / np.linalg.norm(n)
    return x - n[0] * push, y - n[1] * push, z - n[2] * push


def _cracks(shell, d):
    """The dent lies in shadow, its lower lip catches light, and cracks run out of it."""
    p, r = np.array(d["at"], float), d["star"]
    n = p - [0, 0, d["mid"]]
    n /= np.linalg.norm(n)
    across = np.cross([0, 0, 1.0], n)
    across /= np.linalg.norm(across)
    up = np.cross(n, across)

    def flat(x, y, z):  # position on the shell as seen from straight above the dent
        q = np.stack([x, y, z], -1) - p
        return q @ across, q @ up, q @ n > -r * 1.6

    def shade(x, y, z):
        u, v, near = flat(x, y, z)
        return near & (np.hypot(u, v) < r)

    def lip(x, y, z):
        u, v, near = flat(x, y, z)
        return near & (np.abs(np.hypot(u, v) - r - 0.3) < 0.4) & (v < 0.2 * r)

    if d.get("lit", True):
        shell.paint("shade", shade).paint("lite", lip)
    for angle, length in d.get("cracks", []):
        c, s = np.cos(np.radians(angle)), np.sin(np.radians(angle))

        def crack(x, y, z):
            u, v, near = flat(x, y, z)
            a, b = u * c + v * s, v * c - u * s
            return near & (a > r * 0.7) & (a < length) & (np.abs(b - 0.5 * np.sin(1.9 * a)) < 0.36)

        shell.paint("seam", crack)


def maw(k):
    """The dark behind the teeth: it fills the gap when the jaw drops."""
    if not k.get("maw"):
        return []
    w, d, t, y, z = k["maw"]
    return [("head", "maw", block((w, d, t), "dark", 3.0, (28, 16)).move(0, y, z))]


def skull(h):
    """Bare skull: deep sockets with a cold spark, a nose hole and a separate jaw that can drop."""
    k = h["skull"]
    cx, cy, cz = k["centre"]
    r = np.array(k["size"], float)
    m = ellipsoid(r, "bone", (2.5, 2.3), (120, 72)).move(cx, cy, cz)
    m.warp(lambda x, y, z: (x * (1 - 0.16 * np.clip((cz - z) / r[2], 0, 1)), y, z))
    ex, ez, er = k["eyeX"], k["eyeZ"], k["eyeR"]
    front = lambda y: y > cy + 1.0

    def socket(x, y, z):
        a = abs(x) - ex
        b = z - ez + 0.28 * a
        return front(y) & ((a / er[0]) ** 2 + (b / er[1]) ** 2 < 1)

    m.paint("dark", socket)
    m.paint("dark", lambda x, y, z: front(y) & (abs(x) < 0.75) & (abs(z - k["noseZ"]) < 0.7))
    m.paint("dark", lambda x, y, z: front(y) & (z < k["mouthZ"]) & (z > k["mouthZ"] - 0.9))
    parts = [("head", "skull", m), *maw(k)]
    for s in (-1, 1):
        y = cy + r[1] * np.sqrt(max(1 - (ex / r[0]) ** 2 - ((ez - cz) / r[2]) ** 2, 0.05))
        spark = ellipsoid((k["spark"], 0.5, k["spark"]), "eye", seg=(20, 12)).move(s * ex, y + 0.35, ez - 0.15)
        parts.append(("head", "eyes", spark))
    jaw = block(k["jaw"], "bone", 3.4)
    jaw.warp(lambda x, y, z: (x * (1 - 0.12 * np.clip(-z, 0, 2)), y, z))
    jaw.move(0, k["jaw"][1] / 2 - 0.4, -0.7)
    parts.append(("jaw", "jaw", jaw))
    return parts


def zombie(h):
    """Heavy green head: brow like a shelf, lit eyes, a huge underbite. Its stitches are drawn as marks."""
    k = h["zombie"]
    cx, cy, cz = k["centre"]
    r = np.array(k["size"], float)
    m = ellipsoid(r, "skin", (2.6, 2.4), (110, 64)).move(cx, cy, cz)
    ex, ez, er = k["eyeX"], k["eyeZ"], k["eyeR"]
    front = lambda y: y > cy + 1.0

    def socket(x, y, z):
        a = abs(x) - ex
        return front(y) & ((a / er[0]) ** 2 + ((z - ez + 0.25 * a) / er[1]) ** 2 < 1)

    m.paint("dark", socket)
    m.paint("dark", lambda x, y, z: front(y) & (abs(abs(x) - 0.6) < 0.45) & (abs(z - k["noseZ"]) < 0.5))
    parts = [("head", "face", m), *maw(k)]
    y = cy + r[1] * np.sqrt(max(1 - (ex / r[0]) ** 2 - ((ez - cz) / r[2]) ** 2, 0.05))
    for s, size in ((-1, k["glow"][0]), (1, k["glow"][1])):
        parts.append(
            ("head", "eyes", ellipsoid((size, 0.5, size * 0.8), "eye", seg=(20, 12)).move(s * ex, y + 0.3, ez - 0.1))
        )
    a = np.linspace(-1, 1, 15)
    brow = np.stack([a * (ex + 1.9), y + 0.5 - 1.4 * a**2, ez + er[1] + 0.5 + 0.35 * np.abs(a)], 1)
    parts.append(("head", "brow" if h.get("helmet") else "face", tube(brow, 0.95, "skin")))
    w, d, t = k["jaw"]
    jaw = block((w, d, t), "skin", 3.6, (110, 60))
    jaw.move(0, d / 2 - 0.8, -t * 0.22)
    top, face_y = -t * 0.22 + t / 2, d - 0.8
    parts.append(("jaw", "jaw", jaw))
    for x, size in k["teeth"]:
        tooth = spike((x, face_y - 1.0, top - 0.5), (0, 0.1, 1), size[0], size[1], "tooth")
        parts.append(("jaw", "teeth", tooth))
    for s in (-1, 1):
        ear = (
            ellipsoid((0.8, 1.2, 1.5), "skin", seg=(20, 12))
            .turn(rz(20 * s) @ rx(10))
            .move(s * (r[0] + 0.2), cy - 0.5, cz - 0.6)
        )
        if k.get("ears"):
            parts.append(("head", "face", ear))
    return parts
