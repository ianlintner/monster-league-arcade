"""Arms, hands, legs and boots. Limb frames start at the joint and hang along -Z, front to +Y."""

from __future__ import annotations

import numpy as np

from .parts_torso import saw
from .shapes import block, ellipsoid, loft, long_bone, sculpt, tube


def build_limbs(look):
    parts = []
    for name, s in (("R", 1), ("L", -1)):
        arm = {**look["arms"], **look["arms"].get(name, {})}
        leg = {**look["legs"], **look["legs"].get(name, {})}
        parts += bone_arm(arm, name) if arm["type"] == "bone" else flesh_arm(arm, name, s)
        parts += hands(look["hands"], name, s)
        parts += legs(leg, name, s)
        parts += boot(look["boots"], name, s)
    return parts


def bone_arm(a, name):
    """Upper arm: one bone. Forearm: a thicker one. The elbow is a ball that runs into both."""
    u, f, r = a["upper"], a["fore"], a["elbow"]
    parts = [("arm" + name, "arm" + name, long_bone(*u[:3], "bone").move(z=0.4))]
    parts.append(("fore" + name, "fore" + name, grooved(f, "R" == name)))
    parts.append(("fore" + name, "fore" + name, ellipsoid([r] * 3, "bone", seg=(28, 16))))
    parts += bands(a, name)
    return parts


def grooved(f, right):
    """``[length, shaft, knob, turned, width]``: two bones grown together, with a dark line where they meet.

    The limb is ``turned`` outward by so many degrees when he stands, so the line has to lie turned inward to run down
    the middle of what we see, from the front and from behind.
    """
    n, shaft, knob, *groove = f
    m = long_bone(n, shaft, knob, "bone").move(z=0.5)
    if groove:
        a, wide = np.radians(groove[0] if right else -groove[0]), groove[1]
        across = lambda x, y: np.abs(x * np.cos(a) + y * np.sin(a))
        m.paint("crease", lambda x, y, z: (across(x, y) < wide) & (z < -0.16 * n) & (z > -0.88 * n))
    return m


def bands(a, name):
    parts = []
    for joint, z, r, h, label in a.get("bands", []):
        m = loft([(z - h / 2, r, r * 0.92), (z, r * 1.06, r), (z + h / 2, r, r * 0.92)], label, 40, 3)
        parts.append((joint + name, "band" + joint + name, m))
    return parts


def flesh_arm(a, name, s):
    """Thick arm with a biceps and a forearm like a club; a sleeve that is whole or torn off."""
    up = sculpt(loft(a["upperRings"], "skin", 72, 6), a.get("upperBumps", []), s)
    fore = sculpt(loft(a["foreRings"], "skin", 72, 6), a.get("foreBumps", []), s)
    for joint, x, y, z, r, label in a.get("marks", []):
        m = up if joint == "arm" else fore
        blotch = lambda px, py, pz, x=x, y=y, z=z, r=r: (
            ((px * s - x) ** 2 + (py - y) ** 2 + ((pz - z) * 0.8) ** 2) < r * r
        )
        m.paint(label, blotch)
    for joint, z, slope, width in a.get("creases", []):
        m = up if joint == "arm" else fore
        m.paint("crease", lambda px, py, pz, z=z, k=slope, w=width: np.abs(pz - z - k * np.abs(px)) < w)
    parts = [("arm" + name, "arm" + name, up), ("fore" + name, "fore" + name, fore)]
    parts.append(("fore" + name, "fore" + name, ellipsoid([a["elbow"]] * 3, "skin", seg=(36, 20))))
    v = a.get("sleeve")
    if v:
        m = loft(v["rings"], "cloth", 96, 10)
        inner = loft([(z, q * 0.92, w * 0.92, *rest) for z, q, w, *rest in v["rings"]], "dark", 40, 6)

        def under(x, y, z):
            return z < v["hem"] + v.get("ragged", 0) * saw(np.arctan2(y, x), v.get("teeth", 6), 0.15 * s)

        m.cut(under)
        inner.cut(under)
        if v.get("stripe"):
            z0, z1 = v["stripe"]
            m.paint("trim", lambda x, y, z: (z > z0) & (z < z1))
        parts += [("arm" + name, "sleeve" + name, m), ("arm" + name, "sleeveIn" + name, inner)]
    v = a.get("cuffed")
    if v:  # a long sleeve that covers the forearm too
        m = loft(v["rings"], "cloth", 96, 8)
        m.paint("trim", lambda x, y, z: (z > v["stripe"][0]) & (z < v["stripe"][1]))
        for z, slope, width in v.get("folds", []):
            m.paint("fold", lambda x, y, pz, z=z, k=slope, w=width: np.abs(pz - z - k * x) < w)
        parts.append(("fore" + name, "sleeve" + name, m))
    w = a.get("wrap")
    if w:
        m = loft(w["rings"], "cream", 72, 8)
        m.paint(
            "creamShade",
            lambda x, y, z: np.abs(((z + 0.3 * x) / w["pitch"]) % 1 - 0.5) > 0.5 - w.get("line", 0.4) / w["pitch"],
        )
        parts.append(("fore" + name, "wrap" + name, m))
    parts += bands(a, name)
    return parts


def hands(h, name, s):
    """Two shapes per hand: a fist and an open hand. The mover switches between them."""
    w, d, t = h["palm"]
    lab, gap = h["label"], h.get("gap", "dark")
    fist = block((w, d, t), lab, 3.6, (90, 44)).move(0, 0.3, -t * 0.45)
    n = h.get("fingers", 4)

    def between(x, y, z):
        u = (z + t * 0.95) / t * n
        return (y > d * 0.18) & (np.abs(u - np.round(u)) < 0.17) & (np.round(u) > 0) & (np.round(u) < n)

    fist.paint(gap, between)
    fist.paint(gap, lambda x, y, z: (y < 0.1 * d) & (z < -0.3 * t) & (np.abs(np.abs(x) - w / 6) < 0.3))  # its back
    thumb = ellipsoid((w * 0.22, d * 0.42, w * 0.24), lab, seg=(24, 14)).move(-s * w * 0.42, d * 0.32, -t * 0.25)
    parts = [("hand" + name, "fist" + name, fist), ("hand" + name, "fist" + name, thumb)]
    palm = block((w * 0.95, d * 0.62, t * 0.72), lab, 3.2, (48, 24)).move(0, 0, -t * 0.36)
    parts.append(("hand" + name, "open" + name, palm))
    reach, thick = h["finger"]
    for i in range(n):
        u = (i - (n - 1) / 2) / max(n - 1, 1)
        root = np.array([u * w * 0.86, 0, -t * 0.6])
        tip = root + np.array([u * w * h.get("spread", 0.7), reach * 0.42, -reach])
        mid = (root + tip) / 2 + np.array([0, -reach * 0.12, -reach * 0.12])
        parts.append(
            ("hand" + name, "open" + name, tube([root, mid, tip], [thick, thick * 1.05, thick * 0.8], lab, 12))
        )
    a = np.array([-s * w * 0.4, 0.2, -t * 0.25])
    parts.append(
        (
            "hand" + name,
            "open" + name,
            tube([a, a + [-s * w * 0.34, reach * 0.3, -reach * 0.45]], thick * 1.05, lab, 12),
        )
    )
    return parts


def legs(k, name, s):
    """Pants to the knee, then bone or bare shin."""
    thigh = loft(k["thighRings"], k["label"], 84, 8)
    if k.get("stripe"):
        thigh.paint("trim", lambda x, y, z: (s * x > 0) & (np.abs(np.abs(y) - k.get("stripeY", 0)) < k["stripe"]))
    for f in k.get("folds", []):
        z0, slope, width = f
        thigh.paint("fold", lambda x, y, z: np.abs(z - z0 - slope * np.abs(x)) < width)
    if k.get("hole"):
        x0, y0, z0, r = k["hole"]
        rag = lambda x, y, z: 1 + 0.28 * np.sin(6 * np.arctan2(z - z0, x - x0))
        thigh.paint("skin", lambda x, y, z: (y > 0) & ((x * s - x0) ** 2 + (z - z0) ** 2 < (r * rag(x, y, z)) ** 2))
    parts = [("thigh" + name, "thigh" + name, thigh)]
    if k.get("torn"):
        hem, ragged, teeth = k["torn"]
        inner = loft([(z, x * 0.9, y * 0.9) for z, x, y in k["thighRings"]], "dark", 40, 6)
        for m in (thigh, inner):
            m.cut(lambda x, y, z: z < hem + ragged * saw(np.arctan2(y, x), teeth, 0.2 * s))
        parts.append(("thigh" + name, "legIn" + name, inner))
    if k.get("cuff"):
        z, r, h = k["cuff"]
        roll = loft(
            [
                (z - h / 2, r * 0.9, r * 0.86),
                (z - h * 0.2, r, r * 0.96),
                (z + h * 0.2, r, r * 0.96),
                (z + h / 2, r * 0.9, r * 0.86),
            ],
            k.get("cuffLabel", k["label"]),
            48,
            3,
        )
        parts.append(("thigh" + name, "cuff" + name, roll))
    if k["type"] == "bone":
        parts.append(("shin" + name, "shin" + name, grooved(k["shin"], s > 0)))
    else:
        shin = sculpt(loft(k["shinRings"], k.get("shinLabel", "skin"), 64, 7), k.get("shinBumps", []), s)
        for z0, slope, width in k.get("shinCreases", []):
            shin.paint("crease", lambda x, y, z, z0=z0, k=slope, w=width: np.abs(z - z0 - k * x) < w)
        parts.append(("shin" + name, "shin" + name, shin))
    if k.get("knee"):
        y, z, r, label = k["knee"]
        parts.append(("thigh" + name, "knee" + name, ellipsoid(r, label, seg=(36, 20)).move(0, y, z)))
    return parts


def boot(b, name, s):
    """Big cleats: round toe, narrow arch, a sole in two pads, a collar round the ankle."""
    w, d, h = b["size"]
    ankle = b["ankle"]
    m = block((w, d, h), "boot", 3.0, (110, 60)).move(0, b["forward"], -ankle + h / 2)
    toe, arch = b["forward"] + d / 2, b["forward"] - 0.15 * d

    def shape(x, y, z):
        u = np.clip((y - b["forward"]) / (d / 2), -1, 1)
        k = 1 - 0.34 * np.clip(u, 0, 1) ** 1.5
        waist = 1 - 0.22 * np.exp(-(((y - arch) / (0.14 * d)) ** 2))
        return x * waist * (1 + 0.1 * np.clip(u, -0.4, 0.8)), y, -ankle + (z + ankle) * k

    m.warp(shape)
    m.paint("sole", lambda x, y, z: z < -ankle + b["sole"])
    m.paint("hollow", lambda x, y, z: (z < -ankle + b["sole"]) & (np.abs(y - arch) < 0.4))
    if b.get("cap"):
        m.paint("bootCap", lambda x, y, z: (y > toe - b["cap"]) & (z > -ankle + b["sole"]))
    if b.get("laces"):
        m.paint(
            b.get("laceLabel", "trim"),
            lambda x, y, z: (
                (np.abs(x) < w * 0.24)
                & (z > -ankle + b["sole"] + 0.6)
                & (y > 0.4)
                & (y < toe - 2.0)
                & (((y * 0.55) % 1) < 0.5)
            ),
        )
    parts = [("foot" + name, "foot" + name, m)]
    z, r, ch = b["collar"]
    collar = loft([(z - ch / 2, r, r * 1.05), (z + ch / 2, r * 0.92, r * 0.96)], b.get("collarLabel", "boot"), 48, 3)
    parts.append(("foot" + name, "foot" + name, collar))
    return parts
