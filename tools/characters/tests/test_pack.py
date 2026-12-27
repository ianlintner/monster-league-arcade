"""The packed sheet must give back every frame, pixel for pixel, on its feet."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import pack  # noqa: E402

STEPS = [0, 36, 73, 109, 146, 182, 219, 255]
COLOURS = ["%02X%02X49" % (STEPS[i % 8], STEPS[i // 8]) for i in range(15)]


def made_up(seed, count=12):
    """Frames of odd sizes with clear borders, each with its foot point."""
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(count):
        a = np.zeros((60, 70), np.uint8)
        y, x, h, w = rng.integers(2, 12), rng.integers(2, 12), rng.integers(9, 40), rng.integers(9, 50)
        a[y:y + h, x:x + w] = rng.integers(1, 16, (h, w))
        out.append(a)
    return out


class Trim(unittest.TestCase):
    def test_box_is_tight_and_keeps_the_foot_point(self):
        a = np.zeros((20, 20), np.uint8)
        a[5:15, 7:11] = 3
        cut, foot = pack.trim(a, (9, 14))
        self.assertEqual(cut.shape, (10, 4))
        self.assertEqual(foot, (2, 9))

    def test_empty_frame_is_refused(self):
        with self.assertRaises(ValueError):
            pack.trim(np.zeros((8, 8), np.uint8), (4, 4))


class Shelves(unittest.TestCase):
    def test_boxes_do_not_touch(self):
        sizes = [pack.trim(a, (30, 40))[0].shape for a in made_up(1, 40)]
        places, (width, height) = pack.shelves(sizes, 256)
        used = np.zeros((height + 1, width + 1), int)
        for (x, y), (h, w) in zip(places, sizes):
            self.assertLessEqual(x + w, width)
            self.assertLessEqual(y + h, height)
            used[y:y + h + 1, x:x + w + 1] += 1  # with one clear pixel to the right and below
        self.assertEqual(used.max(), 1)


class Sheet(unittest.TestCase):
    def test_every_frame_comes_back(self):
        frames = made_up(2)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "sheet.png"
            entries = pack.write_sheet(path, [pack.trim(a, (30, 41)) for a in frames], COLOURS, 256)
            image = Image.open(path)
            self.assertEqual(image.mode, "P")
            slots = np.array(image)
            for a, (x, y, w, h, fx, fy) in zip(frames, entries):
                back = np.zeros_like(a)
                top, left = 41 - fy, 30 - fx
                back[top:top + h, left:left + w] = slots[y:y + h, x:x + w]
                np.testing.assert_array_equal(back, a)

    def test_colours_in_the_file_are_the_home_kit(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "sheet.png"
            pack.write_sheet(path, [pack.trim(a, (30, 41)) for a in made_up(3, 3)], COLOURS, 256)
            seen = {"%02X%02X%02X" % tuple(c[:3]) for _, c in Image.open(path).convert("RGBA").getcolors(4096) if c[3]}
            self.assertLessEqual(seen, set(COLOURS))

    def test_same_drawing_is_stored_once(self):
        a = made_up(4, 1)[0]
        with tempfile.TemporaryDirectory() as folder:
            entries = pack.write_sheet(Path(folder) / "s.png", [pack.trim(a, (30, 41)), pack.trim(a, (31, 41))], COLOURS, 256)
        self.assertEqual(entries[0][:4], entries[1][:4])
        self.assertEqual(entries[1][4] - entries[0][4], 1)


class Colours(unittest.TestCase):
    def test_off_grid_and_double_colours_are_refused(self):
        pack.check_colours(COLOURS)
        with self.assertRaises(ValueError):
            pack.check_colours([*COLOURS[:-1], "123456"])
        with self.assertRaises(ValueError):
            pack.check_colours([*COLOURS[:-1], COLOURS[0]])
        with self.assertRaises(ValueError):
            pack.check_colours([*COLOURS, "FFFFFF"])


class Description(unittest.TestCase):
    def test_file_is_plain_json_no_line_over_100(self):
        note = {"a": ["N", "NE"], "b": list(range(1000, 1090)), "c": {"d": ["x" * 40, "y" * 40, "z" * 40]}, "e": [], "f": None}
        text = pack.to_json(note)
        self.assertEqual(json.loads(text), note)
        self.assertLessEqual(max(map(len, text.split("\n"))), 100)
        self.assertIn('"a": ["N", "NE"],', text)
        self.assertLess(text.count("\n"), 22)


if __name__ == "__main__":
    unittest.main()
