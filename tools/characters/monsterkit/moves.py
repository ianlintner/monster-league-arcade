"""Moves as plain numbers. One table per move, shared by every monster.

Lengths are in leg lengths (feet, hips) or arm lengths (hands), so a tall runner and a squat
lineman use the same tables. A settings file changes the acting with its ``moves`` block.
"""

from __future__ import annotations

import numpy as np

from .body import merge
from .rig import Rig

RUN_FOOT = [  # right foot over one stride: forward, height, toe lift, heel lift, how far the knee points down
    (0.46, 0.02, 8, 0, 0),  # it lands under a body that leans ahead of it
    (0.02, 0.0, 0, 4, 0),
    (-0.42, 0.0, 0, 26, 0),
    (-0.84, 0.0, 0, 62, 0),  # a long push
    (-1.04, 0.36, -60, 0, -1.0),
    (-0.66, 0.66, -84, 0, -3.0),
    (0.14, 0.64, -44, 0, -0.4),
    (0.56, 0.44, -10, 0, 0),  # knee high, foot under it
]
RUN_HIPS = [-0.20, -0.25, -0.18, -0.13]  # drop of the hips: contact, sink, rise, push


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
            y, z, toe, heel, down = RUN_FOOT[k]
            pose["foot" + name] = {
                "x": s["width"],
                "y": y * s["stride"],
                "z": z * s["lift"],
                "toe": toe,
                "heel": heel,
                "turn": s["turnout"],
                "knee": 8,
                "poleZ": down,
            }
            pose["front"]["foot" + name] = {
                "z": -0.5 * z * s["lift"],
                "y": -0.35 * min(y, 0) * s["stride"],
                "toe": -0.5 * min(toe, 0),
            }
            swing = -np.cos(2 * np.pi * (k + 0.4) / 8)  # arm back when its own leg is forward
            pose["arm" + name] = {
                "swing": 8 + s["arm"] * (swing if swing > 0 else 0.55 * swing),  # he leans: further back would be up
                "out": s["armOut"] - 5 * swing,
                "elbow": s["elbow"] + 20 * min(swing, 0),  # the rear fist low behind the hip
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
        pose["tail"] = [84, 15, 2 * np.pi * i / 8]
        out.append({"pose": pose, "ms": s["ms"], "event": {1: "step", 5: "step"}.get(i)})
    return out


def ground_per_cycle(settings):
    """Ground that one run cycle covers, in pixels at full size, so that a planted foot stays where it is."""
    back = (RUN_FOOT[0][0] - RUN_FOOT[3][0]) / 3  # way of a planted foot from frame to frame, in leg lengths
    stride = settings["moves"]["run"].get("stride", 1.0)
    return back * stride * Rig(settings["body"]).leg * len(RUN_FOOT) * settings.get("fit", 1.0)


PASSER = {  # low and wide, the ball cocked above the shoulder, the other hand ready to fend off
    "pelvis": {"z": -0.28, "x": 0.03, "lean": 12, "yaw": -14, "roll": 3, "y": -0.02},
    "chest": {"lean": 14, "yaw": -10, "roll": -8},
    "head": {"lean": 0, "yaw": -12, "jaw": 16},
    "armR": {"reach": [1.02, 0.12, 0.04], "poleX": 0.25, "poleY": -0.5, "poleZ": -1.0, "palm": 40},
    "armL": {"reach": [0.96, 0.46, -0.30], "poleX": 0.9, "poleY": -0.7, "poleZ": -0.9, "palm": 40},
    "footR": {"x": 0.70, "y": -0.16, "turn": 30, "knee": 34},
    "footL": {"x": 0.76, "y": 0.04, "turn": 30, "knee": 34},
    "pads": {},
    "side": {
        "footR": {"x": -0.42, "y": -0.30, "turn": -14, "knee": -14},
        "footL": {"x": -0.46, "y": 0.34, "turn": -8, "knee": -6},
        "armR": {"reach": [-0.50, -0.62, 0.40]},
        "armL": {"reach": [-0.36, 0.44, 0.34]},
    },
    "front": {"pelvis": {"lean": -7}, "chest": {"lean": -8}, "head": {"lean": -8}},
    "back": {"head": {"up": 3.8}},
    "other": {  # the same stance with the other foot in front
        "pelvis": {"yaw": 20},
        "chest": {"yaw": 14, "roll": -4},
        "footR": {"y": 0.44},
        "footL": {"y": -0.44},
    },
}
LINEMAN = {  # weight low and forward, head sunk between the pads, claws open and wide
    "pelvis": {"z": -0.14, "lean": 18, "yaw": -10, "y": -0.12},
    "chest": {"lean": 20, "yaw": -6, "roll": 4},
    "head": {"lean": 2, "yaw": 0, "jaw": 20, "up": -0.6},
    "armR": {"reach": [1.12, 0.52, -0.56], "poleX": 1.4, "poleY": -0.8, "poleZ": 0.1, "palm": 30},
    "armL": {"reach": [1.08, 0.72, -0.36], "poleX": 1.4, "poleY": -0.6, "poleZ": 0.0, "palm": 30},
    "footR": {"x": 0.64, "y": -0.22, "turn": 32, "knee": 16},
    "footL": {"x": 0.64, "y": 0.20, "turn": 28, "knee": 14},
    "pads": {},
    "side": {
        "footR": {"x": -0.38, "y": -0.28, "turn": -14},
        "footL": {"x": -0.38, "y": 0.30, "turn": -12},
        "armR": {"reach": [-0.24, 0.16, 0.60]},
        "armL": {"reach": [-0.24, 0.06, 0.66]},
        "chest": {"lean": 6},
    },
    "front": {"pelvis": {"lean": -10}, "chest": {"lean": -14}, "head": {"lean": -8, "up": 1.2, "fwd": -1.0}},
    "other": {
        "pelvis": {"yaw": 20},
        "chest": {"yaw": 12, "roll": -8},
        "footR": {"y": 0.46},
        "footL": {"y": -0.46},
        "armR": {"reach": [-0.04, 0.20, 0.20]},
        "armL": {"reach": [0.04, -0.20, -0.20]},
    },
}
HUNTER = {  # on his toes, arms wide and low, head out in front like a dog on a scent
    "pelvis": {"z": -0.26, "lean": 26, "yaw": -8, "y": -0.16, "roll": -3},
    "chest": {"lean": 22, "yaw": -6, "roll": 5},
    "head": {"lean": -4, "yaw": 0, "jaw": 22, "fwd": 1.0},
    "armR": {"reach": [1.10, 0.36, -0.50], "poleX": 1.2, "poleY": -0.9, "poleZ": 0.2, "palm": 20},
    "armL": {"reach": [1.02, 0.56, -0.20], "poleX": 1.2, "poleY": -0.8, "poleZ": 0.2, "palm": 20},
    "footR": {"x": 0.60, "y": -0.20, "heel": 30, "turn": 26, "knee": 30},
    "footL": {"x": 0.62, "y": 0.10, "heel": 22, "turn": 24, "knee": 30},
    "pads": {},
    "side": {
        "footR": {"x": -0.36, "y": -0.26, "turn": -12, "knee": -14},
        "footL": {"x": -0.36, "y": 0.26, "turn": -12, "knee": -14},
        "armR": {"reach": [-0.26, 0.30, 0.16]},
        "armL": {"reach": [-0.26, 0.16, 0.30]},
    },
    "front": {"pelvis": {"lean": -14}, "chest": {"lean": -12}, "head": {"lean": -6, "up": 1.6, "fwd": -2.0}},
    "back": {"head": {"up": 3.0}},
    "other": {"pelvis": {"yaw": 16}, "chest": {"yaw": 12}, "footR": {"y": 0.40}, "footL": {"y": -0.40}},
}
RUNNER = {  # hands on his knees, weight on his toes, eyes up: he only waits for the ball
    "pelvis": {"z": -0.26, "lean": 30, "yaw": -5, "y": -0.20},
    "chest": {"lean": 14, "yaw": -4, "roll": 3},
    "head": {"lean": -6, "yaw": 0, "jaw": 14, "fwd": 0.6},
    "armR": {"plant": [0.70, 0.50], "high": 0.92, "poleX": 1.3, "poleY": -0.5, "poleZ": 0.2},
    "armL": {"plant": [0.70, 0.56], "high": 0.92, "poleX": 1.3, "poleY": -0.5, "poleZ": 0.2},
    "footR": {"x": 0.56, "y": -0.12, "heel": 12, "turn": 24, "knee": 30},
    "footL": {"x": 0.56, "y": 0.02, "heel": 6, "turn": 24, "knee": 30},
    "pads": {},
    "side": {
        "footR": {"x": -0.30, "y": -0.26, "turn": -12, "knee": -16},
        "footL": {"x": -0.30, "y": 0.22, "turn": -12, "knee": -16},
        "armR": {"plant": [-0.36, -0.10]},
        "armL": {"plant": [-0.36, 0.16]},
    },
    "front": {"pelvis": {"lean": -12}, "chest": {"lean": -8}, "head": {"lean": -8, "up": 1.0}},
    "back": {"head": {"up": 2.0}},
    "other": {"pelvis": {"yaw": 12}, "chest": {"yaw": 8}, "footR": {"y": 0.30}, "footL": {"y": -0.30}},
}
SPRINTER = {  # one foot back, one hand out in front: the whistle has not gone yet, and he is already leaving
    "pelvis": {"z": -0.20, "lean": 20, "yaw": -10, "y": -0.04},
    "chest": {"lean": 16, "yaw": -11, "roll": -4},
    "head": {"lean": -8, "yaw": 4, "jaw": 20, "fwd": 0.8},
    "armR": {"reach": [0.92, -0.42, -0.42], "poleX": 0.9, "poleY": -1.0, "poleZ": 0.3},
    "armL": {"reach": [0.74, 0.80, -0.22], "poleX": 0.9, "poleY": -0.4, "poleZ": -0.9, "palm": 30},
    "footR": {"x": 0.52, "y": -0.36, "heel": 36, "turn": 22, "knee": 34},
    "footL": {"x": 0.54, "y": 0.26, "turn": 18, "knee": 34},
    "pads": {},
    "side": {
        "footR": {"x": -0.30, "y": -0.24, "turn": -12, "knee": -16},
        "footL": {"x": -0.30, "y": 0.26, "turn": -10, "knee": -14},
        "armR": {"reach": [-0.50, -0.30, 0.20]},
        "armL": {"reach": [-0.30, 0.16, 0.24]},
    },
    "front": {"pelvis": {"lean": -8}, "chest": {"lean": -8}, "head": {"lean": -4, "up": 1.0}},
    "back": {"head": {"up": 1.6}},
    "other": {"pelvis": {"yaw": 14}, "chest": {"yaw": 12}, "footR": {"y": 0.60}, "footL": {"y": -0.60}},
}
WALL = {  # drawn up to his full height, claws spread as high as his head: nobody gets past him
    "pelvis": {"z": -0.17, "lean": 12, "yaw": -6, "y": -0.08, "roll": 2},
    "chest": {"lean": 16, "yaw": -5, "roll": -3},
    "head": {"lean": 6, "yaw": 0, "jaw": 24, "fwd": 1.0},
    "armR": {"reach": [1.22, 0.34, 0.26], "poleX": 0.6, "poleY": -0.6, "poleZ": -1.0, "palm": 20},
    "armL": {"reach": [1.20, 0.46, 0.06], "poleX": 0.6, "poleY": -0.6, "poleZ": -1.0, "palm": 20},
    "footR": {"x": 0.60, "y": 0.10, "heel": 16, "turn": 26, "knee": 26},
    "footL": {"x": 0.62, "y": -0.18, "heel": 26, "turn": 28, "knee": 26},
    "pads": {},
    "side": {
        "footR": {"x": -0.34, "y": 0.22, "turn": -12, "knee": -12},
        "footL": {"x": -0.34, "y": -0.24, "turn": -12, "knee": -12},
        "armR": {"reach": [-0.40, 0.42, 0.20]},
        "armL": {"reach": [-0.40, 0.30, 0.44]},
    },
    "front": {"pelvis": {"lean": -7}, "chest": {"lean": -10}, "head": {"lean": -6}},
    "back": {"head": {"up": 1.6}},
    "other": {"pelvis": {"yaw": 14}, "chest": {"yaw": 10}, "footR": {"y": -0.36}, "footL": {"y": 0.36}},
}
STANCES = {
    "passer": PASSER,
    "lineman": LINEMAN,
    "hunter": HUNTER,
    "runner": RUNNER,
    "sprinter": SPRINTER,
    "wall": WALL,
}
SCAN = [-1.0, -0.8, 0.0, 0.8, 1.0]  # where the eyes go while he breathes out, from right to left


def stance_pose(style):
    return merge(STANCES[style.get("stance", "passer")], style.get("stancePose"))


def stance(style):
    """Eight frames of heavy breathing: down, and the same five pictures back up. The head looks about."""
    base = stance_pose(style)
    depth, look, n = style.get("breath", 1.0), style.get("scan", 24), len(SCAN) - 1
    over = style.get("overShoulder", 0)  # seen from behind he looks this much further round, so that we see his face
    out = []
    for i in range(n + 1):
        a = 0.5 - 0.5 * np.cos(np.pi * i / n)
        late = 0.5 - 0.5 * np.cos(np.pi * max(i - 0.7, 0) / (n - 0.7))  # the pads follow the chest
        up = {
            "pelvis": {"z": base["pelvis"]["z"] - 0.055 * a * depth, "x": 0.03 * (2 * a - 1) * depth},
            "chest": {"lean": base["chest"]["lean"] + 2.0 * a * depth},
            "head": {
                "yaw": base["head"].get("yaw", 0) + look * SCAN[i],
                "jaw": base["head"].get("jaw", 0) + 5 * late * depth,
            },
            "pads": {"flap": 4 * late * depth, "lift": 0.5 * late * depth},
            "back": {"head": {**base.get("back", {}).get("head", {}), "yaw": over * SCAN[i]}},
            "tail": [66, 16, np.pi * (i / n - 0.5)],
        }
        out.append({"pose": merge(base, up), "ms": style.get("stanceMs", 130), "hands": style.get("hands")})
    return out + out[-2:0:-1]


MOVES = ["stance", "run", "throw", "dive", "fall", "getup", "celebrate"]
LOOPS = {"stance", "run", "celebrate", "carry", "line", "push", "pushed"}
# Moves that cover ground step by step, all with the legs of the run.
STRIDES = {"run", "carry", "take", "stiffarm", "catchover"}
FROM_RUN = {"breaktackle"}  # moves that start or end in it
FLAT = set()  # moves that end or begin on the ground: a sheet shows them from four sides, see ``pack``
SHOW = {"celebrate"}  # moves played to the camera: a sheet shows them from three sides
BOOK = {"stance": stance, "run": run}  # the other files with moves add the rest, see ``learn``


def names(settings):
    return list(settings["moves"].get("list", MOVES))


def learn():
    """Read all files with moves. Each one writes what it knows into ``BOOK``."""
    from . import moves_action, moves_ball, moves_block, moves_falls  # noqa: F401


def loops(move):
    learn()
    return move in LOOPS


def acting(move, settings):
    """What the settings say about one move: what all moves share, the stance they end in, and its own numbers.

    Whoever has the ball under his arm runs the way he always runs, and in every move he shows it the way he
    does when he runs with it (``carry.show``).
    """
    learn()
    book = settings["moves"]
    shared = {k: v for k, v in book.items() if not isinstance(v, dict) and k != "list"}
    stance = {k: v for k, v in book.get("stance", {}).items() if k in ("stance", "stancePose")}
    way = book.get("run") if move in STRIDES | FROM_RUN else None
    own = book.get("carry", {}).get("show")
    return merge(merge({**shared, **stance, **({"show": own} if own else {})}, way), book.get(move))


def waving(shots):
    """Loose cloth goes on waving in moves that say nothing about it."""
    return [{**s, "pose": {"tail": [40, 14, 2 * np.pi * i / 8], **s["pose"]}} for i, s in enumerate(shots)]


def clip(move, settings):
    """Frames of a move for this monster: a list of ``{"pose", "ms", "event", "hands"}``."""
    style = acting(move, settings)
    out = waving(BOOK[move](style))
    for shot in out:  # heavy bodies take longer over everything
        shot["ms"] = round(shot["ms"] * style.get("tempo", 1.0))
        if not settings["body"].get("tail"):  # nothing loose on him, nothing to wave
            shot["pose"].pop("tail", None)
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
    """Fist or open hand: a frame may name the shape per side, fists are the default. A ball only with its owner."""
    if part == "ball":
        return "ball" in shot["pose"]
    hands = shot.get("hands") or {}
    for side in "RL":
        if part.startswith("fist" + side):
            return hands.get(side, "fist") == "fist"
        if part.startswith("open" + side):
            return hands.get(side, "fist") == "open"
    return True
