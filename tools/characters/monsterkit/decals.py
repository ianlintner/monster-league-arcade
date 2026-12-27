"""Marks set by hand on the finished grid: eyes, teeth, stitches, numbers.

At 48 pixels an eye is three pixels wide. Shrinking a modelled eye gives a smudge that changes from
frame to frame, so these marks are tied to a point on the body and drawn in whole pixels.
"""

from __future__ import annotations

import numpy as np

from . import tones, view

SMALL = {
    "0": "111 101 101 101 111",
    "1": "11 01 01 01 01",
    "2": "111 001 111 100 111",
    "3": "111 001 111 001 111",
    "4": "101 101 111 001 001",
    "5": "111 100 111 001 111",
    "6": "111 100 111 101 111",
    "7": "111 001 001 010 010",
    "8": "111 101 111 101 111",
    "9": "111 101 111 001 111",
}
BIG = {
    "0": "01110 11011 11011 11011 11011 11011 01110",
    "1": "0110 1110 0110 0110 0110 0110 1111",
    "2": "11110 00011 00011 01110 11000 11000 11111",
    "3": "11110 00011 00011 01110 00011 00011 11110",
    "4": "11011 11011 11011 11111 00011 00011 00011",
    "5": "11111 11000 11110 00011 00011 11011 01110",
    "6": "01110 11000 11000 11110 11011 11011 01110",
    "7": "11111 00011 00011 00110 00110 01100 01100",
    "8": "01110 11011 11011 01110 11011 11011 01110",
    "9": "01110 11011 11011 01111 00011 00011 01110",
}


FACE = ["skull", "face", "brow", "jaw", "eyes"]
ON = {"head": FACE, "jaw": FACE, "chest": ["jersey", "yoke"]}  # what a mark may be drawn on, unless it says so
USUAL = {"spot": {"size": [1, 1]}, "number": {"joint": "chest", "slot": "trim1"}}


class Marker:
    """Draws one monster's marks on one picture."""

    def __init__(self, slots, facts, meta, joints, basis, nudge, names, size):
        self.out, self.part, self.cover = slots, facts["part"], facts["cover"]
        self.parts, self.joints, self.basis, self.nudge = meta["parts"], joints, basis, nudge
        self.cell, self.slot, self.size = meta["cell"], names, size

    def place(self, joint, point):
        m = self.joints[joint]
        return view.to_pixels(
            m[:3, :3] @ np.array(point, float) + m[:3, 3] + self.nudge.get(joint, 0), self.basis, self.cell
        )[0]

    def facing(self, joint, out):
        n = self.joints[joint][:3, :3] @ np.array(out, float)
        return float(self.basis[2] @ n / np.linalg.norm(n))

    def dot(self, x, y, slot, allowed):
        h, w = self.out.shape
        if (
            0 <= x < w
            and 0 <= y < h
            and self.cover[y, x] > 110
            and self.out[y, x]
            and self.parts[self.part[y, x]] in allowed
        ):
            self.out[y, x] = slot

    def spot(self, d, flip):
        at, out = np.array(d["at"], float), np.array(d["out"], float)
        if flip:
            at, out = at * [-1, 1, 1], out * [-1, 1, 1]
        face = self.facing(d["joint"], out)
        if face < d.get("least", 0.3):
            return
        w, h = d["size"]
        wide = max(1, round(w * self.size * min(1.0, face * d.get("wrap", 1.25))))
        tall = max(1, round(h * self.size))
        px, py, _ = self.place(d["joint"], at)
        if d.get("pair"):  # two eyes stay on one row unless the head clearly tilts
            twin = self.place(d["joint"], at * [-1, 1, 1])[1]
            py = (py + twin) / 2 if abs(py - twin) < 1.6 * self.size else py
        x0, y0 = int(np.floor(px - wide / 2 + 0.5)), int(np.floor(py - tall / 2 + 0.5))
        for y in range(y0, y0 + tall):
            for x in range(x0, x0 + wide):
                self.dot(x, y, self.slot[d["slot"]], d["on"])

    def row(self, d):
        """A line of pixels between two points: teeth (a repeating pattern) or a seam with stitches."""
        if self.facing(d["joint"], d["out"]) < d.get("least", 0.3):
            return
        a, b = self.place(d["joint"], d["from"]), self.place(d["joint"], d["to"])
        n = int(max(abs(round(b[0] - a[0])), abs(round(b[1] - a[1])), 1))
        pattern, middle, knots = d["pattern"], n // 2, d.get("stitch", {})
        for i in range(n):
            t = (i + 0.5) / n
            x, y = int(np.floor(a[0] + (b[0] - a[0]) * t)), int(np.floor(a[1] + (b[1] - a[1]) * t))
            name = pattern[abs(i - middle) % len(pattern)]
            if name:
                self.dot(x, y, self.slot[name], d["on"])
            if knots and (i - middle) % knots["every"] == 0:
                for up in (-1, 1):
                    self.dot(x, y + up, self.slot[knots["slot"]], d["on"])

    def number(self, d, text):
        """Digits, upright and never mirrored, narrower when the surface turns away."""
        face = self.facing(d["joint"], d["out"])
        up = self.basis @ self.joints[d["joint"]][:3, :3] @ np.array(d.get("up", [0, 0, 1.0]))
        lean = np.degrees(np.arctan2(abs(up[0]), up[1]))
        if face < d.get("least", 0.42) or lean > 32:
            return
        flat = abs((self.basis @ self.joints[d["joint"]][:3, 0])[0])  # how much of its width we see
        font = BIG if d.get("big") and self.size > 0.8 and flat > 0.85 else SMALL
        glyphs = [font[c].split() for c in text]
        if flat < d.get("narrow", 0.76) and font is SMALL:
            glyphs = [[r if len(r) < 3 else r[0] + r[2] for r in g] if len(g[0]) == 3 else g for g in glyphs]
        wide = sum(len(g[0]) for g in glyphs) + len(glyphs) - 1
        px, py, _ = self.place(d["joint"], d["at"])
        x, y0 = int(np.floor(px - wide / 2 + 0.5)), int(np.floor(py - len(glyphs[0]) / 2 + 0.5))
        for g in glyphs:
            for r, bits in enumerate(g):
                for c, b in enumerate(bits):
                    if b == "1":
                        self.dot(x + c, y0 + r, self.slot[d["slot"]], d["on"])
            x += len(g[0]) + 1

    def rivets(self, d):
        """Single studs, each a point and the way it faces. ``pair`` sets each one left and right of the middle.
        ``twin`` is the same part on the other side of the body, with the same ones mirrored.
        """
        for joint, side in ((d["joint"], 1), (d.get("twin"), -1)):
            for x, y, z, *out in d["places"] if joint else ():
                at, out = [side * x, y, z], [side * out[0], *out[1:]]
                stud = {**d, "joint": joint, "at": at, "out": out, "size": [1, 1], "on": [joint]}
                for flip in (False, True) if d.get("pair") else (False,):
                    self.spot(stud, flip)

    def ribs(self, d, direction):
        """A rib cage in lines one pixel wide. The body model says where it shows, this says how.

        A beaded column runs down the middle: the spine from behind and from the side, the breastbone
        from the front. Ribs fall away from it, lit on the left: a bright row, a shaded row, a gap, or
        on small drawings a row and a gap. Rows count from the chest's own pixel, so the pattern rides
        along and never crawls.
        """
        pitch = 3 if self.size > d.get("thin", 0.7) else 2
        on = np.isin(self.part, [i for i, n in enumerate(self.parts) if n.startswith(tuple(d["on"]))]) & (self.out > 0)
        other = (self.out > 0) & ~on
        near = np.zeros_like(on)  # one dark pixel stays next to the cloth
        near[1:] |= other[:-1]
        near[:, 1:] |= other[:, :-1]
        near[:, :-1] |= other[:, 1:]
        bone = [self.slot[n] for n in d["ramp"]]
        front = direction in ("S", "SE", "SW")
        cage, spine = d["front"] if front else d["back"], d["back"]
        y0 = int(round(self.place(d["joint"], (0, 0, 0))[1]))
        low = self.place(d["joint"], (0, cage[0], cage[1]))[1]
        for y in np.nonzero(on.any(1))[0]:
            inside = y + 0.5 < low
            deep, z0 = cage if inside else spine
            a, b = self.place(d["joint"], (0, deep, z0)), self.place(d["joint"], (0, deep, z0 + 8))
            axis = int(np.floor(a[0] + (b[0] - a[0]) * np.clip((a[1] - y) / max(a[1] - b[1], 1e-6), -1, 1.5)))
            dim = 2 if front and not inside else 0  # the spine seen through the belly lies in the dark
            for x in np.nonzero(on[y])[0]:
                u = x - axis
                far = max(-u, u - 1, 0)
                beat = (y - y0 + int(far * far * d["fall"])) % pitch
                if far == 0:
                    tone = (4, 4, 3)[beat] - u
                elif near[y, x] or beat == pitch - 1 or not (inside or far == 1):
                    tone = -9
                else:
                    tone = 3 - (u > 0) - (far > d["round"]) - (0 if inside else 1) - beat
                self.out[y, x] = tones.INK if tone < 0 else bone[max(tone - dim, 0)]


def draw(slots, facts, meta, settings, joints, direction, size):
    """All marks of the settings file, in order, on top of a finished picture."""
    basis = view.basis(direction, settings["camera"])
    nudge = view.snap(joints, basis, meta["cell"], settings.get("snap", view.SNAP))
    names = {n: i + 1 for i, n in enumerate(settings["palette"]["slots"])}
    m = Marker(slots.copy(), facts, meta, joints, basis, nudge, names, size)
    for d in settings.get("marks", []):
        kind = d.get("kind", "spot")
        d = {"kind": kind, **USUAL.get(kind, {}), **d}
        d.setdefault("on", ON.get(d["joint"], [d["joint"]]))
        if d.get("sizes") and size not in d["sizes"]:
            continue
        if d["kind"] == "number":
            if settings.get("number"):
                m.number(d, settings["number"])
        elif d["kind"] == "ribs":
            m.ribs(d, direction)
        elif d["kind"] == "rivets":
            m.rivets(d)
        elif d["kind"] == "row":
            m.row(d)
        else:
            for flip in (False, True) if d.get("pair") else (False,):
                m.spot(d, flip)
    return m.out
