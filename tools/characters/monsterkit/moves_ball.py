"""Moves with the ball: the tucked run, the hand-off, two catches, the stiff-arm, breaking a tackle.

From the moment a man has the ball it is part of the drawing, in the crook of his right arm or between his hands, so
that his arm lies over it and his body behind it. ``ball`` in a pose says how he holds it. A man who runs keeps the
legs of the run, frame for frame: the game can change between these moves in the middle of a stride.
"""

from __future__ import annotations

from .body import merge
from .moves import BOOK, stance_pose
from .poses import OPEN, arm, body, foot, frame, hand, leg, pose, turn

HOLD = {"R": "open"}  # the fingers go round the nose of the ball
TUCK = {"swing": -20, "out": 30, "elbow": 106, "twist": -4, "wrist": 70, "ball": [-0.6, 4.9, -0.64]}
SHOWN = {  # how the arm gives way on each side, so that the ball can be seen
    "front": {"swing": 8, "elbow": -18},  # it drops below the pad
    "back": {"swing": -8, "out": 12, "twist": 15, "ball": [-2.6, -3.9, 0.04]},  # the ball lies between arm and ribs
    "other": {
        "swing": -4,
        "out": 6,
        "elbow": -12,
        "twist": 7.5,
        "ball": [-1.3, -1.95, 0.02],
    },  # and as much at an angle
}


def shown(p, own=None):
    """The same pose with the ball under the right arm. ``own`` changes how one man's arm gives way."""
    sides = {side: {**p.get(side, {}), "armR": more} for side, more in merge(SHOWN, own).items()}
    return {**p, **sides, "ball": "tuck"}


def tucked(p, bounce=0.0, own=None):
    """The same body with the ball high against the ribs, the forearm under it and the hand round its nose."""
    return shown({**p, "armR": {**TUCK, "swing": TUCK["swing"] + bounce}}, own)


def strides(style, more=None):
    """The eight frames of the run with the ball. ``more`` holds changes for single frames."""
    out = []
    for i, shot in enumerate(BOOK["run"](style)):
        p = tucked(shot["pose"], (0, 3, 1, -3)[i % 4], style.get("show"))
        hands = HOLD
        if more and i in more:
            p, hands = merge(p, more[i]), OPEN
            p["armL"] = more[i].get("armL", p["armL"])
        out.append({**shot, "pose": p, "hands": hands})
    return out


def carry(style):
    """Head down, ball high and tight, the free arm pumping."""
    return strides(style)


# fmt: off
def stiffarm(style):
    """The free hand goes into the other man's face and pushes him off, without losing a step."""
    reach = lambda x, y, z, lean, look: {
        "armL": hand(x, y, z, (0.8, -0.7, -0.7), palm=30),
        "chest": {"yaw": -8 - lean, "roll": -5 - lean}, "head": {"yaw": look, "jaw": 30},
        "side": {"armL": {"reach": [-0.30, 0.10, 0.10]}},
    }
    out = strides(style, {
        1: reach(0.70, 0.36, -0.10, 0, 16),
        2: reach(0.98, 0.64, 0.10, 6, 30),
        3: reach(1.04, 0.70, 0.14, 8, 34),
        4: reach(1.00, 0.68, 0.10, 8, 34),
        5: reach(1.06, 0.66, 0.06, 4, 26),
        6: reach(0.72, 0.34, -0.20, 0, 12),
    })
    out[2]["event"] = "contact"
    return out


def breaktackle(style):
    """Hit at the waist: he buckles, drops a shoulder, whirls once round to his right and is gone."""
    run = strides(style)
    held = lambda p: {**shown(p, style.get("show")), "tail": [78, 12, 0]}  # the scarf flies one way throughout
    tight = {**TUCK, "out": 6, "elbow": 118, "twist": 40}
    whirl = held(pose(
        body(-0.16, 14, 0, 6), turn(16, 0, -6), turn(4, 26, jaw=30),
        tight, arm(24, 86, 34, 20),
        foot(0.10, 0.02, heel=26, turn=0, knee=10), leg(44, 96, -40, 26), {"lift": 1.8, "flap": 16}
    ))
    return [
        frame(held(pose(
            body(-0.26, 34, 12, 14, y=0.04), turn(26, 10, 14), turn(-20, 8, jaw=36),
            tight, arm(24, 50, 62),
            foot(0.44, 0.34, turn=10), foot(0.50, -0.56, heel=48), {"lift": 2.0, "flap": 14}
        )), 80, "hit", OPEN),
        frame(held(pose(
            body(-0.42, 26, -16, -6, y=-0.02), turn(26, -14, -14), turn(-6, -20, jaw=30),
            tight, arm(-10, 60, 80),
            foot(0.46, 0.22, turn=20), foot(0.56, -0.30, heel=28), {"lift": -1.0}
        )), 80, None, OPEN),
        frame({**whirl, "spin": 2}, 60, None, OPEN),
        frame({**whirl, "spin": 4}, 60, None, OPEN),
        frame({**whirl, "spin": 6}, 60, "free", OPEN),
        frame(held(pose(
            body(-0.32, 30, 10, -8, y=0.02), turn(16, 8, -10), turn(-6, 0, jaw=28),
            TUCK, arm(-6, 78, 40),
            foot(0.50, 0.46, turn=16), foot(0.56, -0.56, heel=52), {"lift": 1.2, "flap": 10}
        )), 80, "step", OPEN),
        run[6], run[7],
    ]


def give(style):
    """The hand-off: upright, the ball comes to the belly and goes out in one hand, waist high, straight ahead."""
    rest = stance_pose(style)
    r, l = foot(0.46, -0.30, turn=26, knee=22), foot(0.44, 0.26, turn=12, knee=20)
    step = foot(0.42, 0.52, turn=6)
    near = lambda y, z: hand(0.18, y, z, (0.9, -0.6, -0.8), palm=70)
    reach = hand(0.30, 1.10, -0.20, (0.9, -0.5, -0.9), palm=80)
    return [
        frame({**pose(
            body(-0.20, 8, 10), turn(12, 6), turn(2, jaw=14),
            near(0.60, -0.50), near(0.62, -0.50), r, l
        ), "ball": "both"}, 90, None, OPEN),
        frame({**pose(
            body(-0.20, 12, 4, y=0.06), turn(12, 4), turn(-2, jaw=16),
            near(0.84, -0.34), near(0.60, -0.46), r, step
        ), "ball": "palm"}, 80, None, OPEN),
        frame({**pose(
            body(-0.22, 18, 10, y=0.12), turn(12, 14), turn(-6, jaw=20),
            reach, arm(-26, 40, 66), foot(0.46, -0.36, heel=26, turn=22), step
        ), "ball": "palm"}, 90, None, OPEN),
        frame(pose(
            body(-0.22, 18, 10, y=0.12), turn(12, 14), turn(-6, jaw=20),
            hand(0.36, 1.06, -0.12, (0.9, -0.5, -0.9), palm=80), arm(-26, 40, 66),
            foot(0.46, -0.36, heel=26, turn=22), step
        ), 80, "give", OPEN),
        frame(pose(
            body(-0.22, 20, -4, y=0.04), turn(20, -4), turn(2, -14, jaw=14),
            near(0.50, -0.56), near(0.52, -0.50), r, foot(0.44, 0.40, turn=10, knee=20)
        ), 110),
        frame(merge(rest, {"pelvis": {"z": -0.28}, "chest": {"lean": 16}}), 100, None, {"L": "open"}),
    ]


def take(style):
    """The runner's side of it: one arm above, one below, the ball lands between them and goes under the arm."""
    run, done = BOOK["run"](style), strides(style)
    above = {"swing": 34, "out": 44, "elbow": 104, "twist": 74, "wrist": 0}
    below = {"swing": 10, "out": 16, "elbow": 88, "twist": 58, "wrist": 0}
    shut = {"swing": 22, "out": 30, "elbow": 108, "twist": 66, "wrist": 10}
    out = []
    for i in range(5):
        p = {**run[i]["pose"], "armR": below, "armL": above, "back": {"armR": {"out": 14}, "armL": {"out": 10}}}
        p["head"] = {**p["head"], "jaw": 20}
        shot = {**run[i], "pose": p, "hands": OPEN}
        if i >= 3:
            p.update(ball="belly", armL=shut, armR={**below, "swing": 18})
        out.append(shot)
    out[3]["event"] = "take"
    return out + done[5:]


def catch(style):
    """Standing: hands up, eyes on it, stretch, grab it overhead, pull it down and put it away."""
    r, l = foot(0.50, -0.16, turn=24), foot(0.50, 0.16, turn=20)
    up = lambda x, y, z: hand(x, y, z, (1.0, -0.4, -0.3), palm=60)
    high = foot(0.42, -0.10, heel=46, turn=16), foot(0.42, 0.10, heel=46, turn=14)
    return [
        frame(pose(
            body(-0.26, 18), turn(14), turn(-12, jaw=12),
            up(0.46, 0.70, -0.16), up(0.46, 0.70, -0.16), r, l
        ), 90, None, OPEN),
        frame(pose(
            body(-0.32, 14), turn(8), turn(-26, jaw=18),
            up(0.44, 0.70, 0.22), up(0.44, 0.70, 0.22), r, l, {"lift": -0.6}
        ), 80, None, OPEN),
        frame(pose(
            body(-0.02, 4), turn(-4), turn(-38, jaw=26),
            up(0.36, 0.44, 0.72), up(0.36, 0.44, 0.72), *high, {"lift": 1.0, "flap": 8}
        ), 70, None, OPEN),
        frame({**pose(
            body(0.06, 2), turn(-8), turn(-40, jaw=30),
            up(0.28, 0.40, 0.78), up(0.28, 0.40, 0.78), *high, {"lift": 1.6, "flap": 12}
        ), "ball": "both"}, 90, "catch", OPEN),
        frame({**pose(
            body(-0.12, 12), turn(10), turn(-8, jaw=22),
            up(0.26, 0.72, 0.14), up(0.26, 0.72, 0.14), r, l, {"lift": 1.0}
        ), "ball": "both"}, 80, None, OPEN),
        frame(shown(pose(
            body(-0.32, 24, -8), turn(24, -6), turn(8, jaw=14),
            TUCK, {"swing": 26, "out": 24, "elbow": 112, "twist": 64}, r, l, {"lift": -1.0}
        ), style.get("show")), 90, "land", OPEN),
        frame(shown(pose(
            body(-0.26, 24, 6), turn(16, 4), turn(-6, jaw=18),
            TUCK, arm(-20, 34, 80), foot(0.40, -0.40, heel=34, turn=12), foot(0.44, 0.30, turn=12)
        ), style.get("show")), 80, None, HOLD),
    ]


def catchover(style):
    """Over the shoulder at full speed: he looks back and up, the hands make a basket, the ball drops in."""
    run, done = BOOK["run"](style), strides(style)
    reach = (
        (0.40, 0.50, -0.10), (0.38, 0.66, 0.16), (0.32, 0.80, 0.36),
        (0.28, 0.84, 0.42), (0.26, 0.80, 0.34), (0.24, 0.62, -0.10),
    )
    out = []
    for i, (x, y, z) in enumerate(reach):
        back = min(i, 3) / 3 if i < 5 else 0.4  # how far he has turned to look
        p = {k: v for k, v in run[i]["pose"].items() if k != "back"}
        chest = p["chest"]
        p["chest"] = {**chest, "lean": chest["lean"] - 14 * back, "yaw": 0.4 * chest["yaw"] + 12 * back}
        p["head"] = {"lean": -30 * back, "yaw": 128 * back, "jaw": 12 + 14 * back, "up": 0.6}
        for side in "RL":
            p["arm" + side] = hand(x, y, z, (1.0, -0.5, -0.9), palm=80)
        if i >= 4:
            p["ball"] = "both"
        out.append({**run[i], "pose": p, "hands": OPEN})
    out[4]["event"] = "catch"
    return out + done[6:]
# fmt: on


BOOK.update(
    carry=carry,
    stiffarm=stiffarm,
    breaktackle=breaktackle,
    give=give,
    take=take,
    catch=catch,
    catchover=catchover,
)
