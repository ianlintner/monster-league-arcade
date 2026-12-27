"""Action moves: throw, dive, big hit and fall, get up, celebrate. Key poses, one per frame.

Every move starts and ends in the stance, except the fall, which ends on the back where the get-up
begins. ``leg`` poses swing freely from the hips, ``foot`` poses stand on the ground.

Each pose reads: body, chest and head; then the right and the left arm; then the right and the left
leg, and what the shoulder pads do.
"""

from __future__ import annotations

from .body import merge
from .moves import BOOK, stance_pose

OPEN = {"R": "open", "L": "open"}


def arm(swing, out, elbow, twist=0, **k):
    return {"swing": swing, "out": out, "elbow": elbow, "twist": twist, **k}


def hand(x, y, z, pole=(0.7, -0.5, -0.7), **k):
    return {"reach": [x, y, z], "poleX": pole[0], "poleY": pole[1], "poleZ": pole[2], **k}


def plant(x, y, high=0.12, **k):
    """A hand on the ground."""
    return {"plant": [x, y], "high": high, **k}


def leg(hip, knee, toe=-20, splay=9, turn=10):
    return {"hip": hip, "knee": knee, "toe": toe, "splay": splay, "turn": turn}


def foot(x, y, z=0.0, toe=0, heel=0, turn=16, knee=18, **k):
    return {"x": x, "y": y, "z": z, "toe": toe, "heel": heel, "turn": turn, "knee": knee, **k}


def body(z, lean, yaw=0, roll=0, x=0.0, y=0.0):
    return {"z": z, "lean": lean, "yaw": yaw, "roll": roll, "x": x, "y": y}


def turn(lean, yaw=0, roll=0, **k):
    return {"lean": lean, "yaw": yaw, "roll": roll, **k}


def pose(pelvis, chest, head, arm_r, arm_l, right, left, pads=None):
    """``right`` and ``left`` are a :func:`foot` or a :func:`leg`."""
    out = {"pelvis": pelvis, "chest": chest, "head": head, "armR": arm_r, "armL": arm_l, "pads": pads or {}}
    for side, limb in (("R", right), ("L", left)):
        out[("foot" if "heel" in limb else "leg") + side] = limb
    return out


ARMS_IN = {
    "armR": {"plant": [-0.55, 0.0]},
    "armL": {"plant": [-0.55, 0.0]},
}  # seen from the side they lie along the body


def lying(p, side=ARMS_IN):
    return {**p, "side": side}


def frame(p, ms, event=None, hands=None):
    return {"pose": p, "ms": ms, **({"event": event} if event else {}), **({"hands": hands} if hands else {})}


# fmt: off
def throw(style):
    """Set, cock, stride, hips, whip, release, follow through, gather."""
    rest = stance_pose(style)
    r, l = foot(0.66, -0.34, turn=44), foot(0.60, 0.28, turn=10)
    step = foot(0.50, 0.62, turn=4)
    return [
        frame(pose(
            body(-0.24, 2, -24), turn(4, -20), turn(-8, 6),
            hand(0.72, 0.30, 0.16), hand(0.36, 0.62, 0.02),
            r, l
        ), 90),
        frame(pose(
            body(-0.25, -4, -34, y=-0.08), turn(-4, -34, -4), turn(-10, 8),
            arm(-12, 86, 96, -100), arm(72, 14, 34),
            r, foot(0.54, 0.30, 0.16, toe=8, turn=10), {"lift": 0.4}
        ), 90),
        frame(pose(
            body(-0.27, -2, -26, y=0.02), turn(-8, -40, -6), turn(-10, 6),
            arm(-20, 90, 104, -112), arm(86, 20, 16),
            r, step, {"flap": 4}
        ), 90),
        frame(pose(
            body(-0.27, 6, 6, y=0.14), turn(2, -22, -4), turn(-8, 2),
            arm(4, 96, 104, -100), arm(52, 40, 70),
            foot(0.62, -0.36, heel=22, turn=20), step, {"rock": -5}
        ), 55),
        frame(pose(
            body(-0.24, 10, 18, y=0.20), turn(8, 4), turn(-6, -2),
            hand(0.46, 0.34, 0.92, (0.9, 0.3, 0.2)), arm(16, 44, 96),
            foot(0.58, -0.38, heel=44, turn=12), step, {"rock": -6, "lift": 0.6}
        ), 45),
        frame(pose(
            body(-0.23, 14, 26, y=0.24), turn(14, 18, 5), turn(-6, -4),
            hand(0.34, 0.86, 0.62, (0.9, 0.2, 0.3)), arm(-8, 40, 100),
            foot(0.54, -0.42, heel=58, turn=8), step, {"rock": 6}
        ), 60, "release", {"R": "open"}),
        frame(pose(
            body(-0.26, 20, 32, y=0.26), turn(24, 28, 8), turn(-4, -6),
            hand(-0.12, 0.80, -0.30), arm(-24, 34, 92),
            foot(0.46, -0.66, 0.24, toe=-52), step, {"rock": 9, "lift": -0.6}
        ), 80, None, {"R": "open"}),
        frame(pose(
            body(-0.30, 18, 18, y=0.14), turn(20, 14, 4), turn(-6, -2),
            hand(0.10, 0.66, -0.58), arm(6, 34, 84),
            foot(0.52, -0.20, 0.10, toe=-20), step
        ), 90),
        frame(merge(rest, {"pelvis": {"z": -0.28}, "chest": {"lean": 16}}), 100),
    ]


def dive(style):
    """Gather, launch, stretch out, hit the ground, slide, push up, stand. The hips stay over the anchor."""
    ahead = lambda s, o, e: arm(s, o, e, 0, wrist=-8)
    flat = {"lift": 0.8, "rock": -8}
    rest = stance_pose(style)
    slide = {"armR": {"plant": [-0.30, 0.1]}, "armL": {"plant": [-0.30, 0.1]}}
    return [
        frame(pose(
            body(-0.42, 30), turn(24), turn(4),
            arm(-52, 26, 46), arm(-52, 26, 46),
            foot(0.44, -0.36, heel=24), foot(0.44, 0.26)
        ), 70),
        frame(pose(
            body(-0.14, 54, y=0.10), turn(12), turn(16),
            ahead(118, 22, 34), ahead(118, 22, 34),
            foot(0.36, -0.74, heel=62), leg(34, 74)
        ), 60, "launch", OPEN),
        frame(pose(
            body(-0.12, 76, y=0.08), turn(2), turn(34),
            ahead(164, 20, 12), ahead(158, 24, 14),
            leg(-16, 10, -46), leg(12, 56, -46), flat
        ), 70, None, OPEN),
        frame(pose(
            body(-0.40, 86, y=0.06), turn(-6), turn(44),
            ahead(168, 16, 8), ahead(166, 18, 8),
            leg(-18, 6, -52), leg(2, 34, -52), flat
        ), 70, "contact", OPEN),
        frame(pose(
            body(-0.84, 90, y=0.04), turn(-14), turn(48),
            ahead(158, 24, 16), ahead(154, 28, 18),
            leg(-20, 34, -50), leg(-12, 62, -50), {"lift": 1.6, "flap": 10}
        ), 70, "land", OPEN),
        frame(lying(pose(
            body(-0.90, 90), turn(-4), turn(62),
            plant(0.80, 2.00, poleZ=0.3), plant(0.90, 1.90, poleZ=0.3),
            leg(-2, 6, -52, 14), leg(4, 22, -52, 14), {"lift": -0.6}
        ), slide), 110, None, OPEN),
        frame(lying(pose(
            body(-0.89, 88), turn(-10), turn(56),
            plant(1.05, 0.95), plant(1.05, 1.05),
            leg(4, 14, -48, 14), leg(18, 50, -40, 16)
        ), slide), 110, None, OPEN),
        frame(lying(pose(
            body(-0.66, 60), turn(4), turn(34),
            plant(0.86, 1.02), plant(0.86, 1.12),
            leg(52, 98, -36, 14), leg(64, 100, -30, 16)
        ), slide), 90, None, OPEN),
        frame(pose(
            body(-0.46, 40), turn(18), turn(14),
            arm(50, 24, 30), arm(26, 26, 60),
            foot(0.52, -0.40, heel=34), foot(0.50, 0.26)
        ), 90),
        frame(merge(rest, {"pelvis": {"z": -0.32, "lean": 22}, "chest": {"lean": 18}}), 90),
    ]


def fall(style):
    """Struck from the front: head snaps, feet leave the ground, back slams down, one bounce, stillness."""
    beside = {"armR": {"out": -40}, "armL": {"out": -46}}
    return [
        frame(pose(
            body(-0.12, -14, y=-0.04), turn(-22, 8), turn(-34, 6, jaw=26),
            arm(58, 34, 30), arm(68, 40, 38),
            foot(0.40, -0.10), foot(0.42, 0.26, toe=16), {"lift": 1.4, "flap": 12}
        ), 90, "hit", OPEN),
        frame(lying(pose(
            body(0.14, -38), turn(-14, 10), turn(-22, 8, jaw=30),
            arm(66, 62, 22), arm(56, 74, 28),
            leg(46, 34, 6), leg(62, 48, 4), {"lift": 1.8, "flap": 14}
        ), beside), 70, None, OPEN),
        frame(lying(pose(
            body(0.02, -66), turn(-10, 6), turn(-46, 4, jaw=22),
            arm(72, 66, 20), arm(62, 78, 24),
            leg(44, 22, 8), leg(60, 36, 4), {"lift": 1.4}
        ), beside), 70, None, OPEN),
        frame(lying(pose(
            body(-0.78, -84), turn(-4), turn(-78, 0, jaw=30),
            plant(1.42, -0.86), plant(1.36, -1.10),
            leg(74, 30, 0), leg(92, 44, 0), {"lift": -1.2, "flap": -8}
        )), 80, "land", OPEN),
        frame(lying(pose(
            body(-0.66, -78), turn(8), turn(-52, 4, jaw=14),
            plant(1.40, -0.80, 0.42), plant(1.34, -1.04, 0.42),
            leg(52, 62, -10), leg(66, 80, -10), {"lift": 1.4, "flap": 10}
        )), 80, None, OPEN),
        frame(lying(pose(
            body(-0.88, -90), turn(-2), turn(-86, 6, jaw=20),
            plant(1.44, -0.76), plant(1.38, -1.12),
            leg(30, 40, -8, 14), leg(44, 62, -8, 14), {"lift": -0.8}
        )), 90, None, OPEN),
        frame(lying(pose(
            body(-0.89, -90), turn(-2), turn(-88, 16, jaw=12),
            plant(1.44, -0.72), plant(1.38, -1.14),
            leg(8, 12, -26, 16, 24), leg(16, 30, -20, 16, 24)
        )), 110, None, OPEN),
        frame(lying(pose(
            body(-0.90, -90), turn(-2), turn(-88, 26, jaw=8),
            plant(1.44, -0.70), plant(1.38, -1.16),
            leg(4, 8, -30, 18, 28), leg(10, 22, -24, 18, 28)
        )), 360, "down", OPEN),
    ]


def getup(style):
    """Sit up, tuck the feet, rise over one knee, stand, shake it off."""
    rest = stance_pose(style)
    up = {"poleZ": 1.6}
    return [
        frame(lying(pose(
            body(-0.89, -80), turn(12), turn(-58, 14),
            plant(1.24, -0.66), plant(1.20, -0.80),
            foot(0.42, 1.10, turn=10, **up), foot(0.42, 0.86, turn=10, **up)
        )), 110, None, OPEN),
        frame(lying(pose(
            body(-0.86, -40, y=-0.10), turn(28), turn(-8, 6),
            plant(0.98, -0.66), arm(-20, 34, 40),
            foot(0.44, 0.78, turn=12, **up), foot(0.44, 0.56, turn=12, **up), {"lift": 0.8}
        ), {"armR": {"plant": [-0.30, 0.0]}}), 90, None, OPEN),
        frame(pose(
            body(-0.76, 4, y=-0.12), turn(34), turn(8),
            plant(0.92, -0.30), arm(56, 24, 40),
            foot(0.50, 0.26, turn=16, **up), foot(0.50, 0.48, turn=16, **up)
        ), 90, None, OPEN),
        frame(pose(
            body(-0.62, 26, y=-0.06), turn(24), turn(18),
            arm(26, 24, 40), arm(54, 24, 46),
            leg(24, 112, -40, 12), foot(0.42, 0.34)
        ), 90),
        frame(pose(
            body(-0.46, 36), turn(20), turn(22),
            arm(10, 26, 50), arm(46, 24, 52),
            foot(0.44, -0.42, heel=40), foot(0.46, 0.30)
        ), 90),
        frame(pose(
            body(-0.30, 24), turn(18), turn(26, 0, jaw=10),
            arm(8, 26, 40), arm(8, 26, 40),
            foot(0.54, -0.24), foot(0.54, 0.22), {"lift": -0.8}
        ), 100),
        frame(merge(rest, {
            "pelvis": {"z": -0.24}, "chest": {"lean": 12},
            "head": {"lean": 6, "yaw": 30, "roll": 8}, "pads": {"rock": 6}
        }), 80),
        frame(merge(rest, {
            "pelvis": {"z": -0.22}, "head": {"lean": 2, "yaw": -28, "roll": -8}, "pads": {"rock": -6}
        }), 80),
        frame(merge(rest, {"pelvis": {"z": -0.22}}), 90),
    ]


def celebrate(style):
    """Leap with both fists up, land, then flex from side to side. A skeleton's skull may spin."""
    spin = style.get("spin", 0) / 4
    up = lambda s: arm(s, 26, 14, -10)
    flex = lambda k: arm(4 + k, 84, 112, -92)
    planted = foot(0.62, -0.10), foot(0.62, 0.10)
    out = [
        frame(pose(
            body(-0.40, 20), turn(22), turn(6),
            arm(-46, 24, 40), arm(-46, 24, 40),
            *planted, {"lift": -0.6}
        ), 90),
        frame(pose(
            body(0.10, 0), turn(-4), turn(-20, jaw=24),
            up(150), up(150),
            foot(0.34, -0.12, 0.18, toe=-50), foot(0.34, 0.06, 0.18, toe=-50), {"lift": -1.0}
        ), 60, "jump"),
        frame(pose(
            body(0.34, -4), turn(-6), turn(-24, jaw=30),
            up(172), up(168),
            leg(36, 92, -40, 14), leg(16, 74, -46, 14), {"lift": 0.6}
        ), 90),
        frame(pose(
            body(0.30, -2), turn(-4), turn(-20, jaw=30),
            up(166), up(172),
            leg(26, 72, -40, 14), leg(24, 80, -46, 14), {"lift": 1.4, "flap": 8}
        ), 90),
        frame(pose(
            body(-0.02, 4), turn(2), turn(-12, jaw=18),
            up(140), up(140),
            foot(0.44, -0.10, 0.10, toe=-36), foot(0.44, 0.08, 0.10, toe=-36), {"lift": 1.6, "flap": 10}
        ), 60),
        frame(pose(
            body(-0.40, 14), turn(14), turn(2),
            flex(0), flex(0),
            *planted, {"lift": -1.0, "flap": -6}
        ), 80, "land"),
    ]
    for i, side in enumerate((1, -1, 1, -1)):
        p = pose(
            body(-0.24, 4, 4 * side, 5 * side, x=0.06 * side), turn(-2, 8 * side, 8 * side),
            turn(-10, spin * (i + 1), 0, jaw=14 if i % 2 else 22),
            flex(6 * side), flex(-6 * side),
            *planted, {"flap": 3 * side}
        )
        out.append(frame(p, 110, "flex" if i == 0 else None))
    return out

# fmt: on


BOOK.update(throw=throw, dive=dive, fall=fall, getup=getup, celebrate=celebrate)
