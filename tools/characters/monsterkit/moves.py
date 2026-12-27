"""Moves as plain numbers. One table per move, shared by every monster.

Lengths are in leg lengths (feet, hips) or arm lengths (hands), so a tall runner and a squat
lineman use the same tables. A settings file changes the acting with its ``moves`` block.
"""

from __future__ import annotations

import numpy as np

from .body import merge
from .rig import mix_poses

RUN_FOOT = [  # right foot over one stride: forward, height, toe lift, heel lift
    (0.62, 0.05, 18, 0), (0.30, 0.0, 0, 0), (-0.14, 0.0, 0, 8), (-0.52, 0.0, 0, 48),
    (-0.80, 0.30, -58, 0), (-0.60, 0.62, -78, 0), (0.06, 0.60, -38, 0), (0.60, 0.34, 6, 0),
]
RUN_HIPS = [-0.21, -0.29, -0.15, -0.07]  # drop of the hips: contact, sink, rise, push


def _wave(i, n, lag=0.0):
    return np.sin(2 * np.pi * (i - lag) / n)


def run(style):
    """Eight frames: contact, sink, rise, push off, then the same on the other foot."""
    s = {"stride": 1.0, "lift": 1.0, "lean": 15, "sway": 1.0, "width": 0.34, "arm": 52, "armOut": 20,
         "elbow": 92, "drop": 0.0, "bob": 1.0, "look": -6, "ms": 71, "turnout": 10, "pads": 1.0, "twist": 1.0, **style}
    out = []
    for i in range(8):
        pose = {}
        for name, k in (("R", i), ("L", (i + 4) % 8)):
            y, z, toe, heel = RUN_FOOT[k]
            pose["foot" + name] = {"x": s["width"], "y": y * s["stride"], "z": z * s["lift"], "toe": toe, "heel": heel,
                                   "turn": s["turnout"], "knee": 16}
            swing = -np.cos(2 * np.pi * (k - 0.3) / 8)  # arm back when its own leg is forward
            pose["arm" + name] = {"swing": 6 + s["arm"] * swing, "out": s["armOut"] - 5 * swing,
                                  "elbow": s["elbow"] + 20 * swing, "twist": 14 + 16 * max(swing, 0), "wrist": 8}
        h = i % 4
        side = 1 if i < 4 else -1
        drop = np.mean(RUN_HIPS) + (RUN_HIPS[h] - np.mean(RUN_HIPS)) * s["bob"] - s["drop"]
        yaw = 13 * np.cos(2 * np.pi * (i - 0.3) / 8) * s["twist"]
        hang = [0.4, 1.0, -0.2, -0.9][h]  # pads arrive a beat after the body
        pose["pelvis"] = {"z": drop, "x": 0.07 * side * [0.3, 1, 0.8, 0.2][h] * s["sway"], "lean": s["lean"] * 0.55,
                          "yaw": yaw, "roll": 5 * side * [0.4, 1, 0.5, -0.2][h] * s["sway"]}
        pose["chest"] = {"lean": s["lean"] * 0.75 + [0, 3, 1, -2][h], "yaw": -yaw * 2.1,
                         "roll": -6 * side * [0.4, 1, 0.6, 0][h] * s["sway"]}
        pose["head"] = {"lean": s["look"] + [0, 5, 0, -3][h], "yaw": -yaw * 0.25, "roll": 0,
                        "jaw": 6 + 10 * max(hang, 0), "up": -0.5 * max(hang, 0)}
        pose["pads"] = {"rock": 7 * _wave(i, 8, 1.3) * s["pads"], "flap": 7 * hang * s["pads"], "lift": 0.7 * hang * s["pads"]}
        out.append({"pose": pose, "ms": s["ms"], "event": {1: "step", 5: "step"}.get(i)})
    return out


PASSER = {
    "pelvis": {"z": -0.24, "lean": 10, "yaw": -8, "y": -0.06}, "chest": {"lean": 12, "yaw": -4}, "head": {"lean": -8, "yaw": 0, "jaw": 4},
    "armR": {"reach": [1.06, 0.34, 0.02], "poleX": 0.5, "poleY": -0.3, "poleZ": -1.0, "wrist": 0},
    "armL": {"reach": [1.12, 0.20, -0.62], "poleX": 1.0, "poleY": -0.7, "poleZ": 0.2},
    "footR": {"x": 0.70, "y": -0.34, "turn": 30, "knee": 26}, "footL": {"x": 0.70, "y": 0.30, "turn": 18, "knee": 20},
    "pads": {},
}
LINEMAN = {
    "pelvis": {"z": -0.22, "lean": 12, "y": -0.10}, "chest": {"lean": 14}, "head": {"lean": -4, "jaw": 8},
    "armR": {"reach": [0.98, 0.50, -0.42], "poleX": 1.2, "poleY": -0.6, "poleZ": 0.0},
    "armL": {"reach": [0.98, 0.50, -0.42], "poleX": 1.2, "poleY": -0.6, "poleZ": 0.0},
    "footR": {"x": 0.86, "y": -0.26, "turn": 24, "knee": 28}, "footL": {"x": 0.86, "y": 0.24, "turn": 22, "knee": 26},
    "pads": {},
}
STANCES = {"passer": PASSER, "lineman": LINEMAN}


def stance_pose(style):
    return merge(STANCES[style.get("stance", "passer")], style.get("stancePose"))


def stance(style):
    """Six frames of breathing and weight shifting. The chest rises first, the pads follow."""
    base = stance_pose(style)
    depth = style.get("breath", 1.0)
    out = []
    for i in range(6):
        a = 0.5 - 0.5 * np.cos(2 * np.pi * i / 6)
        late = 0.5 - 0.5 * np.cos(2 * np.pi * (i - 1) / 6)
        up = {"pelvis": {"z": base["pelvis"]["z"] - 0.055 * a * depth, "x": 0.03 * _wave(i, 6) * depth},
              "chest": {"lean": base["chest"]["lean"] + 2.0 * a * depth},
              "pads": {"flap": 4 * late * depth, "lift": 0.5 * late * depth}}
        out.append({"pose": merge(base, up), "ms": style.get("stanceMs", 120)})
    return out


def play(keys, style):
    """Turn key poses into frames. Each key: ``(pose, frames to get there, ms, extras)``."""
    base = stance_pose(style)
    out, last = [], base
    for pose, steps, ms, *extra in keys:
        full = merge(base, {"armR": None, "armL": None}) if False else pose
        for j in range(1, steps + 1):
            t = j / steps
            t = t * t * (3 - 2 * t) if steps > 2 else t
            out.append({"pose": mix_poses(last, full, t) if j < steps else full, "ms": ms, **(extra[0] if extra and j == steps else {})})
        last = full
    return out


# The open pose the painter sees: a wide stride with the arms clear of the body, so that from every
# side both arms and both legs show most of their surface.
OPEN = {
    "pelvis": {"z": -0.11, "lean": 5}, "chest": {"lean": 7}, "head": {"lean": -6, "jaw": 3},
    "armR": {"swing": -34, "out": 42, "elbow": 40, "twist": -20}, "armL": {"swing": 26, "out": 46, "elbow": 40, "twist": -20},
    "footR": {"x": 0.60, "y": 0.36, "turn": 14, "knee": 20}, "footL": {"x": 0.60, "y": -0.36, "turn": 14, "knee": 20},
    "pads": {},
}


def skin_pose(settings):
    return merge(OPEN, settings["moves"].get("open"))


BOOK = {"stance": stance, "run": run}
LOOPS = {"stance", "run", "celebrate"}


def names(settings):
    return list(settings["moves"].get("list", BOOK))


def loops(move):
    return move in LOOPS


def clip(move, settings):
    """Frames of a move for this monster: a list of ``{"pose", "ms", "event", "hands"}``."""
    style = merge({k: v for k, v in settings["moves"].items() if not isinstance(v, dict)}, settings["moves"].get(move))
    if move not in BOOK:
        from . import moves_action  # noqa: F401  (registers the action moves)
    return BOOK[move](style)


def shows(part, shot):
    """Fist or open hand: a frame may name the shape per side, fists are the default."""
    hands = shot.get("hands") or {}
    for side in "RL":
        if part.startswith("fist" + side):
            return hands.get(side, "fist") == "fist"
        if part.startswith("open" + side):
            return hands.get(side, "fist") == "open"
    return True
