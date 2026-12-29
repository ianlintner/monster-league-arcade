"""What ships: every character in public/assets/characters must be complete and drawable."""

import json
import sys
import unittest
from collections import Counter
from itertools import combinations
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import moves, pack, preview, view  # noqa: E402

NOTES = sorted(pack.PUBLIC.glob("*.json"))
CAST = {"skeleton-runner", "skeleton-qb", "skeleton-defender", "zombie-runner", "zombie-lineman", "zombie-defender"}
ALIKE = 2 / 3  # so much of what two black shapes cover together may be covered by both, at the best shift


class Shipped(unittest.TestCase):
    def setUp(self):
        self.cast = []
        for path in NOTES:
            note = json.loads(path.read_text())
            sheets = {k: np.array(Image.open(path.parent / v["sheet"])) for k, v in note["sizes"].items()}
            self.cast.append((note, sheets))

    def frame(self, note, sheets, size, move, facing, f):
        """One drawing and its nine numbers, read the way the game reads them."""
        count, wide = len(note["moves"][move]["ms"]), len(note["frame"])
        at = (note["facings"].index(facing) * count + f) * wide
        n = note["sizes"][size]["frames"][move][at : at + wide]
        x, y, w, h = n[:4]
        return sheets[size][y : y + h, x : x + w], n

    def every_frame(self):
        for note, sheets in self.cast:
            for size in note["sizes"]:
                for move, about in note["moves"].items():
                    for facing in note["facings"]:
                        for f in range(len(about["ms"])):
                            yield note, size, move, facing, f, *self.frame(note, sheets, size, move, facing, f)

    def test_three_of_each_team_are_there_with_numbers_of_their_own(self):
        self.assertEqual(CAST, {n["id"] for n, _ in self.cast})
        self.assertEqual(sorted(Counter(n["team"] for n, _ in self.cast).values()), [3, 3])
        self.assertEqual(len({n["number"] for n, _ in self.cast}), len(CAST))

    def test_one_character_stays_under_900_kilobytes(self):
        for note, _ in self.cast:
            weight = sum((pack.PUBLIC / size["sheet"]).stat().st_size for size in note["sizes"].values())
            self.assertLess(weight, 900 * 1024, f"{note['id']}: {weight / 1024:.0f} KB")

    def test_moves_sizes_and_facings(self):
        for note, _ in self.cast:
            self.assertEqual(note["facings"], pack.FACINGS)
            self.assertEqual([float(s) for s in note["sizes"]], [float(s) for s in view.SIZES])
            self.assertLessEqual({"stance", "run", "dive", "fall"}, set(note["moves"]))
            for move, about in note["moves"].items():
                self.assertIn(len(about["ms"]), range(8 if move in moves.MOVES else 4, 13), f"{note['id']} {move}")
                for size in note["sizes"].values():
                    self.assertEqual(len(size["frames"][move]), len(about["ms"]) * 8 * len(note["frame"]))

    def test_the_run_says_how_far_it_carries(self):
        for note, _ in self.cast:
            st = preview.settings(note["id"])
            self.assertAlmostEqual(note["moves"]["run"].get("ground", 0), moves.ground_per_cycle(st), delta=0.6)
            for move, about in note["moves"].items():
                self.assertEqual("ground" in about, move in moves.STRIDES, f"{note['id']} {move}")
                self.assertEqual(about.get("ground"), note["moves"]["run"]["ground"] if "ground" in about else None)

    def test_colours(self):
        for note, _ in self.cast:
            c = note["colours"]
            pack.check_colours(c["home"])
            pack.check_colours(c["away"], stored=False)
            for i, (home, away) in enumerate(zip(c["home"], c["away"]), 1):
                if i not in c["kit"]:
                    self.assertEqual(home, away, f"{note['id']}: colour {i} is not part of the kit but changes")
            for size in note["sizes"].values():
                image = Image.open(pack.PUBLIC / size["sheet"])
                self.assertEqual((image.mode, image.info.get("transparency")), ("P", 0))
                got = np.array((image.getpalette() or [])[3 : 3 + 3 * len(c["home"])]).reshape(-1, 3)
                self.assertEqual(["%02X%02X%02X" % tuple(v) for v in got], c["home"])

    def test_frames_are_trimmed_and_stand_on_their_feet(self):
        for note, size, move, facing, f, a, (_, _, w, h, fx, fy, *_) in self.every_frame():
            where = f"{note['id']} {size} {move} {facing} {f}"
            self.assertEqual(a.shape, (h, w), where)
            self.assertTrue(
                a[0].any() and a[-1].any() and a[:, 0].any() and a[:, -1].any(), where + " has a clear border"
            )
            self.assertLessEqual(a.max(), 15, where)
            if move in ("stance", "run"):
                self.assertTrue(0 < fx < w, where)
                self.assertLess(abs(h - fy), 14 * float(size), where + ": the foot point is far from the boots")

    def test_full_size_height(self):
        for note, sheets in self.cast:
            tall = np.median([self.frame(note, sheets, "1", "stance", d, 0)[0].shape[0] for d in note["facings"]])
            self.assertLess(abs(tall - note["tall"]), 3, note["id"])

    def test_black_shapes_of_skeleton_and_zombie_cannot_be_confused(self):
        cast = {n["id"]: (n, s) for n, s in self.cast}
        for facing in pack.FACINGS:
            thin, wide = (
                self.frame(*cast[c], "1", "stance", facing, 0)[0] > 0 for c in ("skeleton-qb", "zombie-lineman")
            )
            self.assertGreater(wide.sum(), 4 / 3 * thin.sum(), f"{facing}: the zombie has to look much heavier")

    def test_no_two_black_shapes_can_be_confused(self):
        """Standing, from every side: where two shapes cover each other best, a good part of them still sticks out."""
        cast = {n["id"]: (n, s) for n, s in self.cast}
        shapes = {(c, d): self.frame(*cast[c], "1", "stance", d, 0)[0] > 0 for c in cast for d in pack.FACINGS}
        for one, two in combinations(sorted(cast), 2):
            best = {
                d: max(self.overlap(shapes[one, d], shapes[two, d], s) for s in range(-15, 16)) for d in pack.FACINGS
            }
            self.assertLess(max(best.values()), ALIKE, f"{one} and {two}: {best}")

    @staticmethod
    def overlap(a, b, shift):
        """Shared part of two shapes that stand on the same line."""
        both = np.zeros((2, 90, 140), bool)
        for i, (shape, x) in enumerate(((a, 30), (b, 30 + shift))):
            both[i, 90 - shape.shape[0] :, x : x + shape.shape[1]] = shape
        return (both[0] & both[1]).sum() / (both[0] | both[1]).sum()

    def test_left_views_are_drawn_not_mirrored(self):
        for note, sheets in self.cast:
            for right, left in (("NE", "NW"), ("SE", "SW")):
                a, b = (self.frame(note, sheets, "1", "run", d, 0)[0] for d in (right, left))
                self.assertFalse(
                    a.shape == b.shape and np.array_equal(a[:, ::-1], b), f"{note['id']} {left} is a mirror picture"
                )


if __name__ == "__main__":
    unittest.main()
