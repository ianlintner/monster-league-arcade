"""Samples are only good for the settings they were taken with. Colours and marks may change without new ones."""

import ast
import contextlib
import copy
import io
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import facts, moves, pack, preview, resolve, view  # noqa: E402

RAW = json.loads((facts.ROOT / "settings" / "skeleton-qb.json").read_text())


def changed(*path, to):
    """The settings with one value changed."""
    st = copy.deepcopy(RAW)
    spot = st
    for key in path[:-1]:
        spot = spot[key]
    spot[path[-1]] = to
    return st


class Recipe(unittest.TestCase):
    def test_shape_pose_and_camera_count(self):
        now = facts.recipe(RAW, "run", 1)
        for st in (
            changed("camera", "cell", to=[120, 112, 70, 84]),
            changed("camera", "light", to=[0.5, 0.7, 0.5]),
            changed("body", "thigh", to=9.9),
            changed("look", "boots", "sole", to=0.5),
            changed("moves", "run", to={"stride": 0.9}),
            {**RAW, "snap": {}},
            {**RAW, "something new": 1},
        ):
            self.assertNotEqual(facts.recipe(st, "run", 1), now)
        self.assertNotEqual(facts.recipe(RAW, "run", 0.88), now)
        self.assertNotEqual(facts.recipe(RAW, "dive", 1), now)

    def test_colours_marks_and_names_do_not(self):
        now = facts.recipe(RAW, "run", 1)
        for key in ("palette", "materials", "marks", "number", "name", "team", "paint"):
            self.assertIn(key, RAW)
            self.assertEqual(facts.recipe(changed(key, to="new"), "run", 1), now, key)
        self.assertEqual(facts.recipe({**RAW, "style": {"calm": 1}}, "run", 1), now)
        self.assertEqual(facts.recipe(preview.settings("skeleton-qb"), "run", 1), now)

    def test_a_move_depends_on_its_own_acting_and_on_the_stance_it_ends_in(self):
        self.assertEqual(facts.recipe(changed("moves", "run", to={"lean": 1}), "dive", 1), facts.recipe(RAW, "dive", 1))
        other = changed("moves", "stance", to={**RAW["moves"]["stance"], "stancePose": {"footR": {"x": 0.9}}})
        self.assertNotEqual(facts.recipe(other, "dive", 1), facts.recipe(RAW, "dive", 1))

    def test_all_code_that_blender_runs_counts(self):
        found, queue = set(), [facts.ROOT / "render_blender.py"]
        while queue:
            file = queue.pop()
            found.add(file.name)
            for n in ast.walk(ast.parse(file.read_text())):
                if isinstance(n, ast.ImportFrom):
                    names = [(n.module or "").split(".")[-1], *(a.name for a in n.names)]
                    near = [facts.ROOT / "monsterkit" / f"{name}.py" for name in names]
                    queue += [f for f in near if f.exists() and f.name not in found]
        acting = {f.name for f in (facts.ROOT / "monsterkit").glob("moves*.py")} | {"poses.py"}  # known by their poses
        self.assertEqual(found - {Path(t).name for t in facts.SHAPERS}, {"facts.py", "choose.py"} | acting)

    def test_a_rewritten_move_counts_and_leaves_the_others_alone(self):
        now = {move: facts.recipe(RAW, move, 1) for move in ("run", "dive", "stance")}
        for change in ({"pelvis": {"z": 0.01}}, {"back": {"head": {"yaw": 1}}}, {"side": {"footR": {"x": 0.01}}}):
            old = moves.BOOK["dive"]

            def dive(style, change=change, old=old):
                first, *rest = old(style)
                return [{**first, "pose": moves.merge(first["pose"], change)}, *rest]

            with mock.patch.dict(moves.BOOK, dive=dive):
                changed_now = {move for move in now if facts.recipe(RAW, move, 1) != now[move]}
            self.assertEqual(changed_now, {"dive"}, change)
        slower = {**RAW, "moves": {**RAW["moves"], "tempo": 2.0}}
        self.assertEqual(facts.recipe(slower, "run", 1), now["run"], "time is no matter for the samples")

    def test_open_hands_count(self):
        def closed(style, old=moves.BOOK["dive"]):
            return [{**shot, "hands": None} for shot in old(style)]

        now = facts.recipe(RAW, "dive", 1)
        with mock.patch.dict(moves.BOOK, dive=closed):
            self.assertNotEqual(facts.recipe(RAW, "dive", 1), now)

    def test_the_last_digit_of_another_computer_does_not_count(self):
        now = facts.recipe(RAW, "run", 1)

        def run(style, old=moves.BOOK["run"]):
            out = old(style)
            out[0]["pose"]["pelvis"]["z"] += 1e-13
            return out

        with mock.patch.dict(moves.BOOK, run=run):
            self.assertEqual(facts.recipe(RAW, "run", 1), now)


class Packing(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root, self.out = Path(folder.name) / "tools", Path(folder.name) / "game"
        shutil.copytree(facts.ROOT / "settings", self.root / "settings")
        for module in (facts, preview):
            patch = mock.patch.object(module, "ROOT", self.root)
            patch.start()
            self.addCleanup(patch.stop)
        for size in (1, 0.88):
            self.take_samples(RAW, size)

    def take_samples(self, st, size, dirs=pack.FACINGS, zoom=facts.ZOOM):
        """What Blender would leave behind, for a body that is one plain egg."""
        cell = view.cell(st, size)
        w, h = cell["size"]
        y, x = np.mgrid[0:h, 0:w] + 0.5
        egg = ((x - w / 2) / 9) ** 2 + ((y - h / 2) / 14) ** 2 < 1
        full = lambda v, kind: np.where(egg, v, 0).astype(kind)
        one = {k: full(255, np.uint8) for k in ("cover", "share", "light", "sky")}
        one["label"], one["part"] = full(resolve.INDEX["cloth"], np.uint8), full(1, np.uint8)
        one["normal"] = np.stack([full(v, np.int8) for v in (0, 0, 127)], -1)
        one["grain"] = full(0, np.int8)
        one["depth"] = full(300, np.float16)
        frames = [[one for _ in dirs] for _ in moves.clip("stance", st)]
        meta = {"move": "stance", "size": size, "zoom": zoom, "dirs": list(dirs), "parts": ["none", "jersey"]}
        meta |= {"cell": cell, "recipe": facts.recipe(st, "stance", size)}
        file = facts.file_of("skeleton-qb", "stance", size)
        file.parent.mkdir(parents=True, exist_ok=True)
        resolve.save(file, frames, json.dumps(meta))

    def write(self, st):
        (self.root / "settings" / "skeleton-qb.json").write_text(json.dumps(st))

    def pack(self):
        with contextlib.redirect_stdout(io.StringIO()):
            return pack.pack("skeleton-qb", self.out, ["stance"], [1, 0.88])

    def sheets(self):
        return {f.name: f.read_bytes() for f in self.out.iterdir()}

    def test_a_moved_camera_is_refused_and_nothing_is_replaced(self):
        self.pack()
        before = self.sheets()
        self.write(changed("camera", "cell", to=[120, 112, 70, 84]))
        with self.assertRaisesRegex(facts.Stale, "stance@1.npz"):
            self.pack()
        self.assertEqual(self.sheets(), before)

    def test_one_old_size_is_enough_to_stop_before_any_sheet(self):
        self.pack()
        before = self.sheets()
        moved = changed("camera", "cell", to=[120, 112, 70, 84])
        self.write(moved)
        self.take_samples(moved, 1)
        with self.assertRaisesRegex(facts.Stale, "stance@0.88.npz"):
            self.pack()
        self.assertEqual(self.sheets(), before)

    def test_missing_samples_and_missing_sides_are_named(self):
        self.take_samples(RAW, 0.88, dirs=["N", "E"])
        with self.assertRaisesRegex(facts.Stale, "stance@0.88.npz.*NE"):
            self.pack()
        facts.file_of("skeleton-qb", "stance", 1).unlink()
        with self.assertRaisesRegex(facts.Stale, "stance@1.npz"):
            self.pack()
        self.assertFalse(self.out.exists())

    def test_a_quick_look_is_not_good_enough_for_sheets(self):
        self.take_samples(RAW, 1, zoom=4)
        with self.assertRaisesRegex(facts.Stale, "stance@1.npz was taken with zoom 4"):
            self.pack()

    def test_new_colours_and_marks_need_no_new_samples(self):
        def sheet():
            with Image.open(self.out / "skeleton-qb-100.png") as im:
                return np.array(im), im.getpalette()

        self.pack()
        old, _ = sheet()
        st = changed("number", to="88")
        kit = [r[0] for r in st["palette"]].index("kit3")
        st["palette"][kit][1] = "B66D24"
        self.write(st)
        note = self.pack()
        new, palette = sheet()
        self.assertEqual(note["colours"]["home"][kit], "B66D24")
        self.assertEqual(palette[3 * kit + 3 : 3 * kit + 6], [0xB6, 0x6D, 0x24])
        self.assertFalse(np.array_equal(old, new), "the number is the old one")


if __name__ == "__main__":
    unittest.main()
