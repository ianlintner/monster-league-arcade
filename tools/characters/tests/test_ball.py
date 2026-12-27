"""The ball in the hand: it goes where the drawn hand is, and on the right side of the drawn body."""

import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import facts, moves, pack, preview, scene, view  # noqa: E402
from monsterkit.rig import Rig  # noqa: E402

CAST = ("skeleton-qb", "zombie-lineman")
PARTS = ["none", "jersey", "helmet", "fistR"]
JERSEY, HELMET, FIST = 1, 2, 3


def drawn_grip(st, pose, facing, size):
    """Middle of the ball on the picture, worked out from the hand after it was put on whole pixels."""
    cell, b = view.cell(st, size), view.basis(facing, st["camera"])
    joints = Rig(st["body"]).solve(moves.seen_from(pose, view.HEADINGS[facing]))
    hand, nudge = joints["handR"], view.snap(joints, b, cell, st.get("snap", view.SNAP))["handR"]
    return view.to_pixels(hand[:3, :3] @ np.array(scene.GRIP) + hand[:3, 3] + nudge, b, cell)[0], cell


class Exported(unittest.TestCase):
    """The numbers in public/assets/characters, all of them."""

    def every_frame(self, cid):
        st, note = preview.settings(cid), json.loads((pack.PUBLIC / f"{cid}.json").read_text())
        wide = len(note["frame"])
        for size in view.SIZES:
            for move in note["moves"]:
                rows = np.array(note["sizes"][f"{size:g}"]["frames"][move]).reshape(8, -1, wide)
                for f, shot in enumerate(moves.clip(move, st)):
                    for d, facing in enumerate(note["facings"]):
                        yield st, size, move, f, shot["pose"], facing, rows[d, f][note["frame"].index("ballX") :]

    def test_the_ball_rides_on_the_hand_as_it_is_drawn(self):
        for cid in CAST:
            off = []
            for st, size, move, f, pose, facing, ball in self.every_frame(cid):
                (x, y, _), cell = drawn_grip(st, pose, facing, size)
                right = [round(x - cell["anchor"][0]), round(y - cell["anchor"][1])]
                if right != list(ball[:2]):
                    off.append((size, move, facing, f))
            self.assertEqual(off, [], f"{cid}: the ball is not in the hand")

    def test_the_ball_never_covers_a_nearer_body_at_its_middle(self):
        for cid in CAST:
            try:
                st = preview.settings(cid)
                facts.check(cid, st, moves.names(st), view.SIZES, pack.FACINGS)
            except facts.Stale as why:
                self.skipTest(f"needs the samples the sheets were made from: {why}")
            wrong, loaded = [], {}
            for st, size, move, f, pose, facing, ball in self.every_frame(cid):
                if (size, move) not in loaded:
                    loaded = {(size, move): facts.load(cid, move, size, st)}
                samples, meta = loaded[size, move]
                one = facts.one(samples, meta, f, facing)
                (x, y, close), cell = drawn_grip(st, pose, facing, size)
                spot = int(y), int(x)
                hand = meta["parts"][one["part"][spot]] in ("fistR", "openR")
                nearer = (view.AWAY - float(one["depth"][spot])) * cell["px"] > close
                if ball[2] == 1 and one["cover"][spot] > 127 and nearer and not hand:
                    wrong.append((size, move, facing, f))
            self.assertEqual(wrong, [], f"{cid}: the ball lies on something that is in front of it")


class Side(unittest.TestCase):
    """Bodies made of flat boards, at a known distance in front of the ball or behind it."""

    def ball(self, *boards, size=1):
        """``boards``: part, first and last column from the ball's middle, pixels nearer than the ball."""
        st = preview.settings("skeleton-qb")
        pose = moves.clip("stance", st)[0]["pose"]
        (x, y, close), cell = drawn_grip(st, pose, "S", size)
        w, h = cell["size"]
        one = {"part": np.zeros((h, w), np.uint8), "cover": np.zeros((h, w), np.uint8), "depth": np.zeros((h, w))}
        for part, left, right, nearer in boards:
            here = slice(int(y) - 12, int(y) + 13), slice(int(x) + left, int(x) + right + 1)
            one["part"][here], one["cover"][here] = part, 255
            one["depth"][here] = view.AWAY - (close + nearer) / cell["px"]
        return scene.held_ball(st, pose, "S", one, {"cell": cell, "size": size, "parts": PARTS})

    def test_in_front_of_the_chest_and_behind_the_helmet(self):
        for size in view.SIZES:
            self.assertEqual(self.ball((JERSEY, -12, 12, -9), size=size)[2], 1)
            self.assertEqual(self.ball((HELMET, -12, 12, 9), size=size)[2], 0)

    def test_the_side_that_gets_more_pixels_right_wins(self):
        self.assertEqual(self.ball((JERSEY, -12, 0, -9), (HELMET, 1, 12, 9))[2], 1)
        self.assertEqual(self.ball((JERSEY, -12, -2, -9), (HELMET, -1, 12, 9))[2], 0)

    def test_nothing_nearer_is_covered_at_its_middle(self):
        self.assertEqual(self.ball((JERSEY, -12, 12, -9), (HELMET, 0, 0, 2))[2], 0)
        self.assertEqual(self.ball((JERSEY, -12, 12, -9), (HELMET, 2, 2, 9))[2], 1)

    def test_the_hand_that_holds_it_does_not_push_it_behind_the_chest(self):
        self.assertEqual(self.ball((JERSEY, -12, 12, -9), (FIST, -12, 1, 9))[2], 1)

    def test_with_nothing_else_behind_it_the_fingers_lie_over_the_ball(self):
        self.assertEqual(self.ball((FIST, -12, 1, 9))[2], 0)
        self.assertEqual(self.ball((FIST, -12, 1, -9))[2], 1)

    def test_in_the_open_it_is_in_front(self):
        self.assertEqual(self.ball()[2], 1)


if __name__ == "__main__":
    unittest.main()
