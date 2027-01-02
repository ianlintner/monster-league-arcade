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


FACE = ["skull", "face", "brow", "jaw", "eyes", "maw"]
ON = {"head": FACE, "jaw": FACE, "chest": ["jersey", "yoke"]}  # what a mark may be drawn on, unless it says so
TURNS = {"front": 24, "turned": 66, "side": 112, "away": 152}  # up to how many degrees off the viewer each face is good
USUAL = {"spot": {"size": [1, 1]}, "number": {"joint": "chest", "slot": "trim1"}}


class Marker:
    """Draws one monster's marks on one picture."""

    def __init__(self, slots, facts, meta, joints, basis, names, size):
        self.out, self.part, self.cover = slots, facts["part"], facts["cover"]
        self.parts, self.joints, self.basis = meta["parts"], joints, basis
        self.cell, self.slot, self.size = meta["cell"], names, size

    def place(self, joint, point):
        m = self.joints[joint]
        return view.to_pixels(m[:3, :3] @ np.array(point, float) + m[:3, 3], self.basis, self.cell)[0]

    def facing(self, joint, out):
        n = self.joints[joint][:3, :3] @ np.array(out, float)
        return float(self.basis[2] @ n / np.linalg.norm(n))

    def takes(self, x, y, allowed):
        """Whether a mark may be drawn on this pixel: a pixel of the body, and of a part that the mark names."""
        h, w = self.out.shape
        inside = 0 <= x < w and 0 <= y < h
        return bool(inside and self.cover[y, x] > 110 and self.out[y, x] and self.parts[self.part[y, x]] in allowed)

    def dot(self, x, y, slot, allowed):
        if self.takes(x, y, allowed):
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

    def face(self, d):
        """A face drawn pixel by pixel: one drawing each for a head seen from the front, half turned, from the side and
        over its shoulder.

        ``at`` is a point between the eyes; ``views`` says which pixel of each drawing lies on it. They look to the
        right and are mirrored for the left. A head that lies down or looks away gets none. Returns whether it drew.
        """
        head = self.joints[d["joint"]][:3, :3]
        ahead, up = self.basis @ head[:, 1], self.basis @ head[:, 2]
        flat = self.basis[2] * [1, 1, 0]
        turn = np.degrees(np.arctan2(ahead[0], head[:, 1] @ flat / np.linalg.norm(flat)))
        tilt = np.degrees(np.arctan2(abs(up[0]), up[1]))
        name = next((n for n, most in TURNS.items() if abs(turn) <= most), None)
        if name not in d["views"] or tilt > d.get("tilt", 30) or up[1] < 0.35:
            return False
        (col, row), rows = d["views"][name]["at"], d["views"][name]["rows"]
        px, py, _ = self.place(d["joint"], d["at"])
        way = -1 if turn < 0 and name != "front" else 1
        for y, line in enumerate(rows):
            for x, letter in enumerate(line):
                if letter in d["letters"]:
                    where = int(np.floor(px)) + way * (x - col), int(np.floor(py)) + y - row
                    self.dot(*where, self.slot[d["letters"][letter]], d["on"])
        return True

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
        if face < d.get("least", 0.42) or lean > d.get("tilt", 32):
            return
        flat = abs((self.basis @ self.joints[d["joint"]][:3, 0])[0])  # how much of its width we see
        font = BIG if d.get("big") and self.size > 0.8 and flat > d.get("flat", 0.85) else SMALL
        glyphs = [font[c].split() for c in text]
        if flat < d.get("narrow", 0.76) and font is SMALL:
            glyphs = [[r if len(r) < 3 else r[0] + r[2] for r in g] if len(g[0]) == 3 else g for g in glyphs]
        wide = sum(len(g[0]) for g in glyphs) + len(glyphs) - 1
        px, py, _ = self.place(d["joint"], d["at"])
        x, y0 = int(np.floor(px - wide / 2 + 0.5)), int(np.floor(py - len(glyphs[0]) / 2 + 0.5))
        strokes, left = [], x
        for g in glyphs:
            strokes += [(left + c, y0 + r) for r, bits in enumerate(g) for c, b in enumerate(bits) if b == "1"]
            left += len(g[0]) + 1
        # half a number reads as dirt, or as another number: then there is none
        if sum(self.takes(*at, d["on"]) for at in strokes) < d.get("whole", 0.7) * len(strokes):
            return
        if d.get("rim"):  # one darker pixel round the strokes, so that they stand out in any light
            for col, row in strokes:
                for dy, dx in tones.RING:
                    self.dot(col + dx, row + dy, self.slot[d["rim"]], d["on"])
        for col, row in strokes:
            self.dot(col, row, self.slot[d["slot"]], d["on"])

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

        A thin, knotted spine runs down the middle; from the front it is the breastbone. Many fine ribs slant down from
        it, lit on the left, darker and shorter toward the waist: a row of bone, a row of dark. Rows count from the
        chest's own pixel, so the pattern rides along and never crawls.
        """
        column = ((3, 4, 2), (1, 3, 0))
        pitch = len(column)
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
            reach = (
                d.get("wide", 99)
                if y < y0 - d.get("full", 99)
                else d.get("wide", 99) - 1 - (y - y0 + d.get("full", 99)) // 3
            )
            for x in np.nonzero(on[y])[0]:
                u = x - axis
                far = max(abs(u) - 1, 0)
                beat = (y - y0 - int(far * d["fall"])) % pitch
                if far == 0:
                    tone = column[beat][u + 1]
                elif near[y, x] or beat == pitch - 1 or not (inside or far == 1) or far > reach:
                    tone = -9
                else:
                    tone = 3 - (u > 0) - (far > d["round"]) - (0 if inside else 1)
                self.out[y, x] = tones.INK if tone < 0 else bone[max(tone - dim, 0)]


def draw(slots, facts, meta, settings, joints, direction, size):
    """All marks of the settings file, in order, on top of a finished picture."""
    basis = view.basis(direction, settings["camera"])
    joints = view.placed(joints, basis, meta["cell"], settings)
    names = {n: i + 1 for i, n in enumerate(settings["palette"]["slots"])}
    m = Marker(slots.copy(), facts, meta, joints, basis, names, size)
    drawn = False  # whether the face is there already; marks with ``spare`` only stand in for it
    for d in settings.get("marks", []):
        kind = d.get("kind", "spot")
        d = {"kind": kind, **USUAL.get(kind, {}), **d}
        d.setdefault("on", ON.get(d["joint"], [d["joint"]]))
        if (d.get("sizes") and size not in d["sizes"]) or (d.get("spare") and drawn):
            continue
        if d["kind"] == "face":
            drawn = m.face(d) or drawn
        elif d["kind"] == "number":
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
