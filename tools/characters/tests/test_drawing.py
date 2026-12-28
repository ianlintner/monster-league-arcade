"""Colours, lines, hand-set marks and the flicker measure."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import decals, flicker, preview, tones, view  # noqa: E402
from monsterkit.resolve import INDEX  # noqa: E402

STYLE = preview.style_of(preview.settings("skeleton-qb"))


def ball(size=24, radius=8.0, label="kit"):
    """Facts of a lit ball in the middle of a picture."""
    y, x = np.mgrid[0:size, 0:size] + 0.5 - size / 2
    inside = x * x + y * y < radius**2
    z = np.sqrt(np.clip(radius**2 - x * x - y * y, 0, None))
    n = np.stack([x, -y, z], -1) / radius
    light = np.clip(n @ (np.array([-0.56, 0.68, 0.48]) / np.linalg.norm([-0.56, 0.68, 0.48])), 0, 1)
    return {
        "label": np.where(inside, INDEX[label], 0).astype(np.uint8),
        "part": inside.astype(np.uint8),
        "cover": (inside * 255).astype(np.uint8),
        "share": (inside * 255).astype(np.uint8),
        "normal": np.round(np.where(inside[..., None], n, 0) * 127).astype(np.int8),
        "light": np.round(light * inside * 255).astype(np.uint8),
        "sky": (inside * 200).astype(np.uint8),
        "depth": (300 - z).astype(np.float16),
        "grain": np.zeros((size, size), np.int8),
    }


class Shading(unittest.TestCase):
    def test_light_comes_from_the_top_left(self):
        slots = tones.finish(ball(), STYLE)
        self.assertGreater(slots[8:12, 8:12].mean(), slots[13:18, 13:18].mean() + 0.8)

    def test_outline_closes_the_shape(self):
        slots = tones.finish(ball(), STYLE)
        solid = slots > 0
        for d in tones.CROSS:
            rim = solid & ~tones.shift(solid, *d, fill=False)
            self.assertTrue((slots[rim] == tones.INK).all(), "a coloured pixel touches the background")

    def test_one_material_uses_only_its_own_ramp(self):
        used = set(np.unique(tones.finish(ball(label="bone"), STYLE))) - {0, tones.INK}
        self.assertLessEqual(used, set(STYLE["materials"]["bone"]["ramp"]))

    def test_worn_cloth_gets_other_tones_but_no_new_colours(self):
        """Mottling moves a pixel up or down the ramp of its own material."""
        rough = {**ball(), "grain": np.random.default_rng(1).integers(-127, 128, (24, 24)).astype(np.int8)}
        plain, worn = tones.finish(ball(), STYLE), tones.finish(rough, STYLE)
        self.assertGreater((plain != worn).sum(), 20)
        self.assertLessEqual(set(np.unique(worn)) - {0}, {tones.INK, *STYLE["materials"]["kit"]["ramp"]})

    def test_far_limbs_are_darker(self):
        near = ball()
        far = {**near, "behind": np.full(near["cover"].shape, 40.0)}
        near = {**near, "behind": np.zeros(near["cover"].shape)}
        self.assertLess(tones.paint(far, STYLE).sum(), tones.paint(near, STYLE).sum())


class Marks(unittest.TestCase):
    def number(self, facing, text="13", head_from=60, lean=0, **more):
        """The back number of a body that faces ``facing``, as rows of 0 and 1.

        A head covers the picture from column ``head_from`` on, and the chest leans ``lean`` degrees to the right.
        """
        h = w = 60
        part = np.ones((h, w), np.uint8)
        part[:, head_from:] = 2
        facts = {"part": part, "cover": np.full((h, w), 255, np.uint8)}
        chest = np.eye(4)
        c, s = np.cos(np.radians(lean)), np.sin(np.radians(lean))
        chest[:3, :3] = [[c, 0, s], [0, 1, 0], [-s, 0, c]]
        joints = {"chest": chest}
        st = preview.settings("skeleton-qb")
        meta = {"parts": ["none", "jersey", "skull"], "cell": {"size": [w, h], "anchor": [30, 40], "px": 1.0}}
        m = decals.Marker(
            np.full((h, w), 3, np.uint8),
            facts,
            meta,
            joints,
            view.basis(facing, st["camera"]),
            {"ink": 1, "trim1": 8},
            1.0,
        )
        m.number(
            {
                "kind": "number",
                "joint": "chest",
                "at": [0, -5, 10],
                "out": [0, -1, 0.3],
                "slot": "trim1",
                "on": ["jersey"],
                **more,
            },
            text,
        )
        hit = m.out == 8
        ys, xs = np.nonzero(hit)
        return hit[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].astype(int) if len(ys) else None

    def test_number_is_never_mirrored(self):
        straight = self.number("N")
        self.assertEqual(["".join(map(str, r)) for r in straight], ["110111", "010001", "010111", "010001", "010111"])
        right, left = self.number("NE"), self.number("NW")
        np.testing.assert_array_equal(right, left)
        self.assertGreater(right[:, -1].sum(), right[:, -2].sum() if right.shape[1] < 6 else 0)

    def test_number_hides_when_the_back_turns_away(self):
        self.assertIsNone(self.number("S"))
        self.assertIsNone(self.number("E"))

    def test_half_a_number_is_not_drawn(self):
        """A head over one of the two digits would leave "1", which is another man."""
        whole = self.number("N")
        self.assertIsNone(self.number("N", head_from=30))
        np.testing.assert_array_equal(self.number("N", head_from=32), whole[:, :-1])  # one column is no harm
        self.assertIsNotNone(self.number("N", head_from=30, whole=0.2))

    def test_a_mark_can_allow_more_lean_for_a_man_who_runs_bent_over(self):
        self.assertIsNone(self.number("N", lean=40))
        self.assertIsNotNone(self.number("N", lean=40, tilt=46))


class Flicker(unittest.TestCase):
    def test_moving_a_drawing_is_not_flicker(self):
        rng = np.random.default_rng(5)
        a = np.zeros((40, 40), np.uint8)
        a[10:22, 12:26] = rng.integers(1, 6, (12, 14))
        moved = np.roll(a, (3, -2), (0, 1))
        self.assertEqual(flicker.changed(a, moved, a > 0), 0.0)

    def test_new_pixels_count(self):
        rng = np.random.default_rng(6)
        a, b = np.zeros((40, 40), np.uint8), np.zeros((40, 40), np.uint8)
        a[10:22, 12:26], b[10:22, 12:26] = rng.integers(1, 6, (2, 12, 14))
        self.assertGreater(flicker.changed(a, b, a > 0), 0.5)


if __name__ == "__main__":
    unittest.main()
