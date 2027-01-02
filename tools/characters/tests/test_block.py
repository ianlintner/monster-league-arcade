"""Two bodies locked in a block: hands on the other man, no gap, and no head in front of the other face."""

import functools
import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import moves, moves_block, pack, preview, view  # noqa: E402
from monsterkit.rig import Rig  # noqa: E402

REAPERS, STIFFS = (
    [name for name in names if (pack.PUBLIC / f"{name}.json").exists()]
    for names in (("skeleton-qb", "skeleton-defender"), ("zombie-lineman", "zombie-defender"))
)
SHOVES = (("push", "pushed"), ("pushed", "push"), ("push", "push"))


@functools.cache
def block(cid):
    """What the file for the game says about blocks."""
    return json.loads((pack.PUBLIC / f"{cid}.json").read_text())["block"]


def spot(joints, name, *point):
    return (joints[name] @ [*point, 1.0])[:3]


class Man:
    """One of the two, in his own space: his feet at the origin, the other one straight ahead."""

    def __init__(self, cid, move, frame, facing):
        self.st = preview.settings(cid)
        clip = moves.clip(move, self.st)
        pose = moves.seen_from(clip[frame % len(clip)]["pose"], view.HEADINGS[facing])
        self.j = Rig(self.st["body"]).solve(pose)
        self.fit = self.st.get("fit", 1.0)  # his own units, so many pixels each
        self.reach = block(cid)["reach"]

    def pads(self):
        """How far ahead his shoulder pads come."""
        return self.fit * spot(self.j, "chest", 0, self.st["body"]["deep"], self.st["body"]["shoulderZ"])[1]

    def palm(self, side):
        return self.fit * spot(self.j, "hand" + side, 0, 0, -0.5 * self.st["look"]["hands"]["palm"][2])

    def face(self):
        return self.fit * spot(self.j, "head", 0, 3, 4.5)


def aside(one, two):
    """How far to the left the other stands: half of it is each man's own."""
    return moves_block.ASIDE * (one + two) / 2


class Locked(unittest.TestCase):
    """At the distance that the files in public/assets/characters give: whoever wins, at any moment, from any side."""

    def fights(self):
        for a in REAPERS:
            for b in STIFFS:
                for mine, yours in SHOVES:
                    for frame in range(8):
                        for late in (0, 3):  # nobody steps in time with the other
                            for i, facing in enumerate(view.ROUND):
                                back = view.ROUND[(i + 4) % 8]
                                one, two = Man(a, mine, frame, facing), Man(b, yours, frame + late, back)
                                yield f"{a} {mine} {b} {yours} {frame + 1} {facing}", facing, one, two

    @staticmethod
    def across(point, apart, left):
        """A point of the other man in the space of this one, who stands ``left`` of him."""
        return np.array([-point[0] - left, apart - point[1], point[2]])

    def test_pads_and_hands_meet(self):
        for name, _, one, two in self.fights():
            apart = one.reach + two.reach
            between = apart - two.pads() - one.pads()
            self.assertTrue(3 < between < 9, f"{name}: {between:.1f} pixels between the pads")
            for man, other in ((one, two), (two, one)):
                wide = other.fit * (other.st["body"]["padX"] + other.st["look"]["pads"]["size"][0])
                hand = man.fit * man.st["look"]["hands"]["palm"][0] / 2
                for side in "RL":
                    x, y, _ = self.across(man.palm(side), apart, aside(one.fit, two.fit))
                    self.assertLess(y - other.pads(), 3, f"{name}: the {side} hand of {man.st['id']} pushes air")
                    self.assertLess(abs(x), wide + hand, f"{name}: the {side} hand of {man.st['id']} is beside him")

    def test_no_head_hides_the_other_face(self):
        """From the side and at an angle, where both heads are on one height. From the front, one is above another."""
        for name, facing, one, two in self.fights():
            if facing in ("N", "S"):
                continue
            theirs = self.across(two.face(), one.reach + two.reach, aside(one.fit, two.fit))
            turn = view.rz(-view.HEADINGS[facing])
            right, up, _ = view.basis("N", one.st["camera"]) @ turn @ (theirs - one.face())
            clear = 10 * (one.fit + two.fit) / 2  # heads are as much smaller as their owners are drawn
            self.assertGreater(np.hypot(right, up), clear, f"{name}: the faces lie on each other")

    def test_the_files_say_how_far_apart_they_stand(self):
        for cid in (*REAPERS, *STIFFS):
            st = preview.settings(cid)
            drawn = [round(v * st.get("fit", 1.0), 1) for v in (st["body"]["reach"], moves_block.ASIDE)]
            self.assertEqual([block(cid)["reach"], block(cid)["aside"]], drawn, cid)

    def test_the_meeting_points_put_the_feet_there(self):
        """The game lays the two points on each other. Then the feet must be where the poses expect them."""
        for a in REAPERS:
            for b in STIFFS:
                apart = block(a)["reach"] + block(b)["reach"]
                left = aside(*(preview.settings(c).get("fit", 1.0) for c in (a, b)))
                for i, facing in enumerate(view.ROUND):
                    told = np.subtract(block(a)["meet"][i], block(b)["meet"][(i + 4) % 8])
                    basis = view.basis(facing, preview.settings(a)["camera"])
                    right, up, _ = basis @ self.across(np.zeros(3), apart, left)
                    np.testing.assert_allclose(told, [right, -up], atol=0.11, err_msg=f"{a} {facing} {b}")


if __name__ == "__main__":
    unittest.main()
