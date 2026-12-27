"""Moves as plain numbers. One table per move, shared by every monster.

Lengths are in leg lengths (feet, hips) or arm lengths (hands), so a tall runner and a squat
lineman use the same tables. A settings file changes the acting with its ``moves`` block.
"""

from __future__ import annotations

import numpy as np

from .body import merge
from .rig import Rig

RUN_FOOT = [  # right foot over one stride: forward, height, toe lift, heel lift
    (0.62, 0.05, 18, 0),
    (0.30, 0.0, 0, 0),
    (-0.14, 0.0, 0, 8),
    (-0.52, 0.0, 0, 48),
    (-0.80, 0.30, -58, 0),
    (-0.60, 0.62, -78, 0),
    (0.06, 0.60, -38, 0),
    (0.60, 0.34, 6, 0),
]
RUN_HIPS = [-0.21, -0.29, -0.15, -0.07]  # drop of the hips: contact, sink, rise, push


def _wave(i, n, lag=0.0):
    return np.sin(2 * np.pi * (i - lag) / n)


def run(style):
    """Eight frames: contact, sink, rise, push off, then the same on the other foot."""
    s = {
        "stride": 1.0,
        "lift": 1.0,
        "lean": 15,
        "sway": 1.0,
        "width": 0.34,
        "arm": 52,
        "armOut": 20,
        "elbow": 92,
        "flare": 0,
        "sideLean": 0,
        "apart": 0.48,
        "drop": 0.0,
        "bob": 1.0,
        "look": -6,
        "ms": 71,
        "turnout": 10,
        "pads": 1.0,
        "twist": 1.0,
        **style,
    }
    out = []
    for i in range(8):
        pose = {"apart": s["apart"], "front": {}}
        for name, k in (("R", i), ("L", (i + 4) % 8)):
            y, z, toe, heel = RUN_FOOT[k]
            pose["foot" + name] = {
                "x": s["width"],
                "y": y * s["stride"],
                "z": z * s["lift"],
                "toe": toe,
                "heel": heel,
                "turn": s["turnout"],
                "knee": 16,
            }
            pose["front"]["foot" + name] = {
                "z": -0.5 * z * s["lift"],
                "y": -0.35 * min(y, 0) * s["stride"],
                "toe": -0.5 * min(toe, 0),
            }
            swing = -np.cos(2 * np.pi * (k - 0.3) / 8)  # arm back when its own leg is forward
            pose["arm" + name] = {
                "swing": 6 + s["arm"] * swing,
                "out": s["armOut"] - 5 * swing,
                "elbow": s["elbow"] + 20 * swing,
                "twist": 14 + 16 * max(swing, 0),
                "wrist": 8,
            }
        h = i % 4
        side = 1 if i < 4 else -1
        drop = np.mean(RUN_HIPS) + (RUN_HIPS[h] - np.mean(RUN_HIPS)) * s["bob"] - s["drop"]
        yaw = 13 * np.cos(2 * np.pi * (i - 0.3) / 8) * s["twist"]
        hang = [0.4, 1.0, -0.2, -0.9][h]  # pads arrive a beat after the body
        pose["pelvis"] = {
            "z": drop,
            "x": 0.07 * side * [0.3, 1, 0.8, 0.2][h] * s["sway"],
            "lean": s["lean"] * 0.55,
            "yaw": yaw,
            "roll": 5 * side * [0.4, 1, 0.5, -0.2][h] * s["sway"],
        }
        pose["chest"] = {
            "lean": s["lean"] * 0.75 + [0, 3, 1, -2][h],
            "yaw": -yaw * 2.1,
            "roll": -6 * side * [0.4, 1, 0.6, 0][h] * s["sway"],
        }
        # The head only bobs. Held still otherwise, the helmet is the same drawing in every frame.
        pose["head"] = {"lean": s["look"], "yaw": 0, "jaw": 6 + 10 * max(hang, 0), "up": -0.5 * max(hang, 0)}
        pose["pads"] = {
            "rock": 7 * _wave(i, 8, 1.3) * s["pads"],
            "flap": 7 * hang * s["pads"],
            "lift": 0.7 * hang * s["pads"],
        }
        pose["side"] = {
            "footR": {"x": -0.45 * s["width"], "turn": -6},
            "footL": {"x": -0.45 * s["width"], "turn": -6},
            "armR": {"out": -0.4 * s["armOut"]},
            "armL": {"out": -0.4 * s["armOut"]},
            "pelvis": {"lean": 0.55 * s["sideLean"]},
            "chest": {"lean": 0.75 * s["sideLean"]},
        }
        pose["back"] = {"armR": {"twist": -s["flare"]}, "armL": {"twist": -s["flare"]}}
        out.append({"pose": pose, "ms": s["ms"], "event": {1: "step", 5: "step"}.get(i)})
    return out


def ground_per_cycle(settings):
    """Ground that one run cycle covers, in pixels at full size, so that a planted foot stays where it is."""
    back = (RUN_FOOT[0][0] - RUN_FOOT[3][0]) / 3  # way of a planted foot from frame to frame, in leg lengths
    stride = settings["moves"]["run"].get("stride", 1.0)
    return back * stride * Rig(settings["body"]).leg * len(RUN_FOOT)


PASSER = {  # left shoulder downfield, ball hand by the ear, eyes scanning
    "pelvis": {"z": -0.27, "lean": 11, "yaw": -14, "y": -0.04},
    "chest": {"lean": 13, "yaw": -8, "roll": -4},
    "head": {"lean": -6, "yaw": 0, "jaw": 4},
    "armR": {"reach": [1.00, 0.26, -0.06], "poleX": 0.6, "poleY": -0.2, "poleZ": -1.0, "wrist": 0},
    "armL": {"reach": [1.06, 0.40, -0.44], "poleX": 1.0, "poleY": -0.6, "poleZ": 0.0},
    "footR": {"x": 0.84, "y": -0.32, "turn": 34, "knee": 38},
    "footL": {"x": 0.84, "y": 0.30, "turn": 20, "knee": 32},
    "pads": {},
    "side": {
        "footR": {"x": -0.46, "y": -0.20, "turn": -14, "knee": -20},
        "footL": {"x": -0.46, "y": 0.22, "turn": -8, "knee": -18},
        "armR": {"reach": [0, -0.22, 0.04]},
        "armL": {"reach": [-0.26, 0.30, 0.0]},
    },
    "other": {  # the same stance with the other foot in front
        "pelvis": {"yaw": 28},
        "chest": {"yaw": 16, "roll": 8},
        "footR": {"y": 0.58},
        "footL": {"y": -0.58},
    },
}
LINEMAN = {  # weight low and forward, fists ready to strike
    "pelvis": {"z": -0.36, "lean": 20, "y": -0.16},
    "chest": {"lean": 22},
    "head": {"lean": -6, "jaw": 8},
    "armR": {"reach": [0.96, 0.62, -0.46], "poleX": 1.3, "poleY": -0.5, "poleZ": 0.2},
    "armL": {"reach": [0.96, 0.62, -0.46], "poleX": 1.3, "poleY": -0.5, "poleZ": 0.2},
    "footR": {"x": 1.04, "y": -0.26, "turn": 30, "knee": 40},
    "footL": {"x": 1.04, "y": 0.24, "turn": 28, "knee": 38},
    "pads": {},
    "side": {
        "footR": {"x": -0.58, "y": -0.34, "turn": -16, "knee": -24},
        "footL": {"x": -0.58, "y": 0.36, "turn": -14, "knee": -22},
        "armR": {"reach": [-0.10, -0.06, -0.12]},
        "armL": {"reach": [-0.10, 0.10, -0.24]},
    },
    "other": {"footR": {"y": 0.48}, "footL": {"y": -0.48}},
}
STANCES = {"passer": PASSER, "lineman": LINEMAN}
SCAN = [-0.8, -1.0, -1.0, -0.4, 0.5, 0.8, 0.8, 0.1]  # where the eyes go while standing


def stance_pose(style):
    return merge(STANCES[style.get("stance", "passer")], style.get("stancePose"))


def stance(style):
    """Eight frames of heavy breathing. The chest rises first, the pads follow, the head looks about."""
    base = stance_pose(style)
    depth, look, n = style.get("breath", 1.0), style.get("scan", 24), len(SCAN)
    out = []
    for i in range(n):
        a = 0.5 - 0.5 * np.cos(2 * np.pi * i / n)
        late = 0.5 - 0.5 * np.cos(2 * np.pi * (i - 1.3) / n)
        up = {
            "pelvis": {"z": base["pelvis"]["z"] - 0.055 * a * depth, "x": 0.03 * _wave(i, n) * depth},
            "chest": {"lean": base["chest"]["lean"] + 2.0 * a * depth},
            "head": {
                "yaw": base["head"].get("yaw", 0) + look * SCAN[i],
                "jaw": base["head"].get("jaw", 0) + 5 * late * depth,
            },
            "pads": {"flap": 4 * late * depth, "lift": 0.5 * late * depth},
        }
        out.append({"pose": merge(base, up), "ms": style.get("stanceMs", 130), "hands": style.get("hands")})
    return out


MOVES = ["stance", "run", "throw", "dive", "fall", "getup", "celebrate"]
LOOPS = {"stance", "run", "celebrate"}
BOOK = {"stance": stance, "run": run}  # moves_action adds the rest


def names(settings):
    return list(settings["moves"].get("list", MOVES))


def loops(move):
    return move in LOOPS


def acting(move, settings):
    """What the settings say about one move: what all moves share, the stance they end in, and its own numbers."""
    book = settings["moves"]
    shared = {k: v for k, v in book.items() if not isinstance(v, dict) and k != "list"}
    stance = {k: v for k, v in book.get("stance", {}).items() if k in ("stance", "stancePose")}
    return merge({**shared, **stance}, book.get(move))


def clip(move, settings):
    """Frames of a move for this monster: a list of ``{"pose", "ms", "event", "hands"}``."""
    style = acting(move, settings)
    if move not in BOOK:
        from . import moves_action  # noqa: F401  (registers the action moves)
    out = BOOK[move](style)
    for shot in out:  # heavy bodies take longer over everything
        shot["ms"] = round(shot["ms"] * style.get("tempo", 1.0))
    return out


def seen_from(pose, heading):
    """The pose as an artist would cheat it for one view.

    ``pose["side"]`` holds small changes that fade in as the body turns sideways: there a wide stance
    puts one boot far above the other and hides an arm behind the head. ``pose["front"]`` does the
    same for a body that comes at us, where a leg kicked up behind is lost, and ``pose["back"]`` for one
    that runs away, where the pads would hide the arms. ``pose["other"]`` turns a one-sided stance
    round on the two diagonals where it would show us its narrow side. At an angle
    the boots stay ``pose["apart"]`` leg lengths apart on the screen, so that no leg hides the other.
    """
    across, toward = np.sin(np.radians(heading)), -np.cos(np.radians(heading))
    views = {"side": across**2, "front": max(toward, 0) ** 2, "back": max(-toward, 0) ** 2}
    views["other"] = max(-2 * toward * across, 0)
    out = {k: v for k, v in pose.items() if k not in (*views, "apart")}
    for name, share in views.items():
        for part, more in pose.get(name, {}).items() if share > 0.05 else ():
            now = dict(out.get(part, {}))
            for k, v in more.items():
                now[k] = (
                    [a + share * b for a, b in zip(now[k], v)] if isinstance(v, list) else now.get(k, 0) + share * v
                )
            out[part] = now
    slant = 2 * toward * abs(across)
    if "apart" in pose and slant > 0.05:
        far, near = ("footR", "footL") if across < 0 else ("footL", "footR")
        gap = (out[far]["x"] + out[near]["x"]) * toward + (out[far]["y"] - out[near]["y"]) * abs(across)
        more = max(pose["apart"] - gap, 0) / (toward + abs(across)) * slant
        out[far] = {**out[far], "x": out[far]["x"] + more, "y": out[far]["y"] + more}
    return out


def shows(part, shot):
    """Fist or open hand: a frame may name the shape per side, fists are the default."""
    hands = shot.get("hands") or {}
    for side in "RL":
        if part.startswith("fist" + side):
            return hands.get(side, "fist") == "fist"
        if part.startswith("open" + side):
            return hands.get(side, "fist") == "open"
    return True
