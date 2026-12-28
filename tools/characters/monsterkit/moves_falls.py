"""More ways to go down, and up again from the belly. They end where the dive and the fall end, so ``getup`` and
``pushup`` follow on without a jump, and those last pictures cost nothing in the sheet."""

from __future__ import annotations

from .moves import BOOK, FLAT, waving
from .poses import OPEN, arm, body, foot, frame, leg, pose, turn


# fmt: off
def trip(style):
    """Caught by the foot: one leg stays behind, arms row, he goes down flat on his face and slides."""
    dive = waving(BOOK["dive"](style))
    return [
        frame(pose(
            body(-0.18, 32, y=0.02), turn(20, -8), turn(-8, jaw=32),
            arm(36, 40, 30), arm(74, 44, 34),
            foot(0.34, -0.86, 0.20, toe=-60), foot(0.40, 0.34), {"lift": 1.6, "flap": 12}
        ), 90, "hit", OPEN),
        frame(pose(
            body(-0.26, 56, 6, y=0.10), turn(12, 6), turn(8, jaw=36),
            arm(104, 40, 24), arm(84, 60, 30),
            leg(-34, 30, -50), foot(0.38, -0.30, heel=62), {"lift": 1.8, "flap": 14}
        ), 70, None, OPEN),
        frame(pose(
            body(-0.50, 76, 4, 8, y=0.10), turn(2, 0, 6), turn(28, jaw=36),
            arm(138, 34, 20), arm(120, 46, 24),
            leg(-26, 40, -50), leg(-10, 70, -50), {"lift": 1.2}
        ), 60, None, OPEN),
        *dive[4:7],
        {**dive[6], "ms": 320, "event": "down"},
    ]


def slam(style):
    """Wrapped up from his right: he folds round the arm, both feet leave the grass, he is turned over and put down."""
    fall = waving(BOOK["fall"](style))
    return [
        frame(pose(
            body(-0.14, 10, -10, -24, x=-0.06), turn(16, -8, -22), turn(-8, 16, 14, jaw=34),
            arm(60, 86, 40), arm(34, 58, 60),
            foot(0.22, 0.10, 0.10, toe=-14), foot(0.52, -0.16, heel=20), {"lift": 1.8, "flap": 16}
        ), 90, "hit", OPEN),
        frame(pose(
            body(0.10, -10, -18, -52, x=-0.12), turn(6, -6, -14), turn(-8, 10, 16, jaw=34),
            arm(70, 100, 24), arm(60, 96, 30),
            leg(30, 40, -30, 24), leg(16, 66, -40, 10), {"lift": 1.8, "flap": 16}
        ), 70, "lift", OPEN),
        frame(pose(
            body(-0.10, -58, -14, -36, x=-0.08), turn(-4, 0, -8), turn(-30, 4, 8, jaw=30),
            arm(80, 90, 18), arm(66, 96, 24),
            leg(58, 40, -10, 20), leg(40, 70, -20, 12), {"lift": 1.4, "flap": 12}
        ), 60, None, OPEN),
        *fall[3:],
    ]


def pushup(style):
    """Up from the belly: the last four frames of the dive."""
    return waving(BOOK["dive"](style))[6:]
# fmt: on


BOOK.update(trip=trip, slam=slam, pushup=pushup)
FLAT.update({"trip", "slam", "pushup"})
