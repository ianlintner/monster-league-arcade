"""The fight on the line: three-point stance, explode, engage, push, get pushed, pancake.

Two locked bodies stand face to face, each ``body.reach`` away from the line where they meet and each ``ASIDE`` to the
left of the other. Whoever they are, their pads stop ``NEAR`` before that line, so there is room for the hands and none
for a gap: each fist lies on the pad in front of it. The heads pass: both men carry them to their own right, and who
loses gets his chin pushed up and back.
"""

from __future__ import annotations

import numpy as np

from .body import merge
from .moves import BOOK, LOOPS, stance_pose
from .poses import OPEN, arm, body, foot, frame, hand, leg, lying, plant, pose, touch, turn

ASIDE = 2  # the other man stands this far to the left, so that the heads pass each other
HIGH, LOW = (12.0, 2.0, 34.0), (17.0, 2.0, 29.0)  # where the right and the left fist grip him, in pixels
OUT, DOWN = (0.9, -0.4, -1.6), (0.6, -0.4, -2.0)  # which way the right and the left elbow point: down, under the pads
NEAR = -3.0  # where the pads stop, in pixels before the line
PUSH_FOOT = [  # right foot over one cycle of short, hard steps: forward, height, toe lift, heel lift
    (0.16, 0.0, 0, 0),
    (0.03, 0.0, 0, 6),
    (-0.10, 0.0, 0, 16),
    (-0.23, 0.0, 0, 30),
    (-0.36, 0.0, 0, 46),
    (-0.38, 0.12, -40, 0),
    (-0.10, 0.18, -16, 0),
    (0.16, 0.08, 6, 0),
]


def low_front(p, up=0.0, k=0.7, glare=0):
    """Seen from the front a man bent low would hide behind his own helmet, so there he straightens up.

    ``glare`` turns his head further from behind and less from the front, so that both views show his face.
    """
    more = {"pelvis": {"lean": -k * p["pelvis"]["lean"]}, "chest": {"lean": -k * p["chest"]["lean"]}}
    return {**p, "front": {**more, "head": {"up": up, "yaw": -glare}}, "back": {"head": {"yaw": glare}}}


def at_line(sink=0.0, rock=0.0, up=0.0):
    """Down on one hand: back flat, tail high, head up, the other arm cocked."""
    return low_front(pose(
        body(-0.40 - sink, 58, -4, y=-0.30 + rock), turn(24, 4), turn(-14, 0, jaw=18, up=1.0 + up),
        plant(0.10, 0.92, poleX=1.0, poleY=-0.6), hand(0.72, 0.10, -0.50, (1.2, -0.8, 0.6)),
        foot(0.56, -0.62, heel=38, turn=14, knee=22), foot(0.60, -0.08, heel=8, turn=20, knee=26)
    ))


def line(style):
    """Eight frames of waiting to be let loose: he rocks on his hand and breathes through his teeth."""
    out = []
    for i in (0, 1, 2, 3, 3, 2, 1, 0):
        a = i / 3
        out.append(frame(at_line(0.02 * a, 0.05 * a, 0.7 * a), 120, None, {"R": "open"}))
    return out


# fmt: off
def explode(style):
    """Out of the three-point stance: load, hand up, first step, hips through, strike, lock."""
    return [
        frame(at_line(0.06, -0.10), 90, None, {"R": "open"}),
        frame(low_front(pose(
            body(-0.42, 50, y=-0.14), turn(20), turn(-16, jaw=24),
            arm(-6, 20, 40), arm(-34, 30, 60),
            foot(0.52, -0.62, heel=54), foot(0.56, 0.02)
        )), 60, "go"),
        frame(low_front(pose(
            body(-0.34, 42, 8, y=-0.02), turn(16, -8), turn(-12, jaw=26),
            arm(-40, 30, 80), arm(-46, 30, 80),
            foot(0.46, 0.20, 0.16, toe=-10), foot(0.52, -0.42, heel=46)
        )), 60),
        frame(low_front(pose(
            body(-0.32, 36, 10, y=0.02), turn(12, -10), turn(-10, jaw=28),
            arm(-34, 34, 96), arm(-30, 34, 100),
            foot(0.50, 0.42), foot(0.50, -0.66, heel=58)
        )), 60),
        frame(low_front(pose(
            body(-0.28, 28, 4, y=0.04), turn(10, -4), turn(-14, jaw=30),
            touch(HIGH[0], -6, 32), touch(LOW[0], -6, 27),
            foot(0.54, 0.20), foot(0.48, 0.10, 0.18, toe=-14)
        )), 50, None, OPEN),
        frame(lock(style, -0.22, 22, 6, -20, (0.04, 0.06), (0.10, 0.36), pads={"lift": 1.4, "flap": 8}), 80, "contact"),
        frame(lock(style, -0.28, 22, 10, -12, (-0.02, 0.24), (-0.10, 0.10)), 80),
        frame(locked(style, 0), 80),
    ]


def lock(style, z, lean, chest, head, right, left, pads=None, jaw=26, hands=0.0, near=NEAR, neck=-1.5):
    """Both hands on the other man. ``right`` and ``left`` say how far back and how far up each heel is.

    ``crouch`` in the settings is how much deeper a tall body bends, so that all pads meet at one height. ``neck`` is how
    far the head is pushed back.
    """
    (ry, rh), (ly, lh) = right, left
    return low_front(pose(
        {**body(z - style.get("crouch", 0), lean, 0, 3, x=0.05), "meet": near}, turn(chest, -4, 4),
        turn(head, 14, 0, jaw=jaw, right=2.0, fwd=neck, up=0.4),
        touch(HIGH[0], HIGH[1] + hands, HIGH[2], OUT), touch(LOW[0], LOW[1] + hands, LOW[2], DOWN),
        foot(0.78, ry, heel=60 * rh, turn=30, knee=18), foot(0.78, ly, heel=60 * lh, turn=30, knee=18), pads
    ), 3.0, 0.65)


def engage(style):
    """From a run or a stance into the other man: gather, strike, hit, give, sink, lock."""
    return [
        frame(low_front(pose(
            body(-0.34, 24, 10, y=-0.10), turn(20, -10), turn(-8, jaw=20),
            arm(-30, 32, 90), arm(-26, 32, 96),
            foot(0.54, -0.44, heel=34), foot(0.56, 0.22)
        )), 70),
        frame(low_front(pose(
            body(-0.32, 28, 6, y=-0.02), turn(14, -6), turn(-12, jaw=26),
            touch(HIGH[0], -7, 31), touch(LOW[0], -7, 26),
            foot(0.52, 0.10, 0.12, toe=-10), foot(0.56, -0.16, heel=20)
        )), 60, None, OPEN),
        frame(lock(style, -0.22, 18, 4, -22, (0.18, 0.0), (-0.34, 0.6), {"lift": 1.8, "flap": 10}), 60, "contact"),
        frame(lock(style, -0.20, 10, 4, -26, (0.14, 0.0), (-0.38, 0.5), {"lift": 1.0, "flap": 5}, jaw=32, near=NEAR - 1.5), 70),
        frame(lock(style, -0.30, 18, 8, -16, (0.06, 0.0), (-0.38, 0.5), {"lift": -0.6}), 80),
        frame(lock(style, -0.34, 20, 8, -14, (-0.06, 0.1), (-0.34, 0.5)), 80),
        frame(lock(style, -0.30, 20, 9, -14, (0.02, 0.1), (-0.40, 0.7)), 80),
        frame(locked(style, 0), 80),
    ]


def locked(style, i, lean=28, chest=10, back=0.0, sign=1, head=-10, neck=-1.5):
    """Frame ``i`` of the shoving match. ``sign`` -1 runs the feet the other way.

    The leg that drives reaches out behind and to the side, the other one bends under the body: seen from the front
    or from behind, only the side step tells the two apart.
    """
    p = lock(style, -0.25 - 0.3 * back, lean, chest, head, (0, 0), (0, 0), neck=neck)
    for name, k in (("R", i), ("L", i + 4)):
        y, z, toe, heel = PUSH_FOOT[sign * k % 8]
        p["foot" + name] = foot(0.70 - 0.70 * y, y + back, z, toe, heel, 26, 34)
    beat = np.cos(4 * np.pi * i / 8)  # he rises with every push of a leg
    p["pelvis"]["z"] += 0.025 * beat
    p["pelvis"]["x"] = 0.05 - 0.07 * np.cos(2 * np.pi * (i - 0.5) / 8) * sign  # over the bent leg
    p["pelvis"]["roll"] += 4 * np.sin(2 * np.pi * i / 8)
    p["pads"] = {"lift": 0.5 * beat, "rock": 4 * np.sin(2 * np.pi * i / 8)}
    p["head"]["jaw"] = 24 + 6 * beat
    return p


def push(style):
    """Short, hard steps against the other man's weight."""
    return [frame(locked(style, i), 80, {0: "step", 4: "step"}.get(i)) for i in range(8)]


def pushed(style):
    """Losing: chest up, heels digging, one step back after the other."""
    return [frame(locked(style, i, 0, 2, 0.12, -1, -16, -3.5), 80, {2: "step", 6: "step"}.get(i)) for i in range(8)]


def pancake(style):
    """He lifts the other man off his feet, drives him into the ground, lies on him and gets up again."""
    rest = stance_pose(style)
    return [
        frame(lock(style, -0.42, 34, 8, -10, (0.04, 0.0), (-0.44, 0.7), {"lift": -1.0}), 90),
        frame(lock(style, -0.16, 20, -4, -26, (-0.10, 0.4), (-0.52, 0.9), {"lift": 1.8, "flap": 10}, 34, 3.0, 3.0), 70, "lift"),
        frame(pose(
            body(-0.22, 48, y=0.16), turn(14), turn(-2, jaw=34),
            arm(92, 18, 24), arm(88, 18, 28),
            foot(0.44, -0.62, heel=64), leg(20, 70, -30), {"lift": 1.0}
        ), 60, None, OPEN),
        frame(pose(
            body(-0.44, 76, y=0.10), turn(6), turn(30, jaw=34),
            arm(112, 26, 20), arm(108, 28, 24),
            leg(-10, 16, -46), leg(10, 60, -46), {"lift": 1.4, "flap": 8}
        ), 60, None, OPEN),
        frame(lying(pose(
            body(-0.68, 88), turn(-8), turn(46, 10, jaw=20),
            plant(1.10, 1.30, 0.34), plant(1.16, 1.10, 0.34),
            leg(-6, 20, -50, 16), leg(4, 40, -50, 16), {"lift": 1.8, "flap": 12}
        ), {}), 90, "land", OPEN),
        frame(lying(pose(
            body(-0.72, 86), turn(-6), turn(40, -10, jaw=30),
            plant(1.10, 1.20, 0.30), plant(1.16, 1.00, 0.30),
            leg(2, 14, -50, 18), leg(12, 48, -44, 18), {"lift": -0.8}
        ), {}), 150, None, OPEN),
        frame(pose(
            body(-0.58, 62), turn(4), turn(14, jaw=26),
            plant(0.90, 0.92, 0.30), plant(0.90, 0.98, 0.30),
            leg(56, 100, -36, 14), leg(66, 100, -30, 16)
        ), 100, None, OPEN),
        frame(pose(
            body(-0.44, 44), turn(18), turn(8, jaw=30),
            arm(18, 34, 40), arm(24, 34, 50),
            foot(0.58, -0.36, heel=30), foot(0.58, 0.24)
        ), 90, None, OPEN),
        frame(merge(rest, {"pelvis": {"z": -0.30}, "head": {"jaw": 34}}), 100, None, OPEN),
    ]


BOOK.update(line=line, explode=explode, engage=engage, push=push, pushed=pushed, pancake=pancake)
LOOPS.update({"line", "push", "pushed"})
