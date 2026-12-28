"""The words key poses are written in, shared by all files with moves.

``leg`` poses swing freely from the hips, ``foot`` poses stand on the ground. Each pose reads: body, chest and
head; then the right and the left arm; then the right and the left leg, and what the shoulder pads do.
"""

from __future__ import annotations

OPEN = {"R": "open", "L": "open"}


def arm(swing, out, elbow, twist=0, **k):
    return {"swing": swing, "out": out, "elbow": elbow, "twist": twist, **k}


def hand(x, y, z, pole=(0.7, -0.5, -0.7), **k):
    return {"reach": [x, y, z], "poleX": pole[0], "poleY": pole[1], "poleZ": pole[2], **k}


def touch(x, y, z, pole=(0.8, -0.5, -0.6), **k):
    """A palm on the man in front, in pixels: across, beyond the line where two locked bodies meet, above the ground."""
    return {"touch": [x, y, z], "poleX": pole[0], "poleY": pole[1], "poleZ": pole[2], **k}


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
