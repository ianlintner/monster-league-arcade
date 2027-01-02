"""The ball in the hand: it goes where the drawn hand is, and on the right side of the drawn body."""

import json
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import facts, moves, pack, preview, scene, view  # noqa: E402
from monsterkit.rig import Rig  # noqa: E402

CAST = tuple(sorted(path.stem for path in pack.PUBLIC.glob("*.json")))
PARTS = ["none", "jersey", "helmet", "fistR"]
JERSEY, HELMET, FIST = 1, 2, 3


def drawn_grip(st, pose, facing, size):
    """Middle of the ball on the picture, worked out from the hand after it was put on whole pixels."""
    facing = view.turned(facing, pose)  # in a whirl the body faces another way than the sheet says
    cell, b = view.cell(st, size), view.basis(facing, st["camera"])
    joints = Rig(st["body"]).solve(moves.seen_from(pose, view.HEADINGS[facing]))
    if "ball" in pose:
        return view.to_pixels(view.placed(joints, b, cell, st)["ball"][:3, 3], b, cell)[0], cell
    hand, nudge = joints["handR"], view.snap(joints, b, cell, st.get("snap", view.SNAP))["handR"]
    return view.to_pixels(hand[:3, :3] @ np.array(scene.GRIP) + hand[:3, 3] + nudge, b, cell)[0], cell


FIXTURE = Path(__file__).resolve().parent / "fixtures" / "real-ball-samples.npz"


def middle_covered(st, pose, facing, size, one, meta, ball):
    """True when ``ballInFront == 1`` yet a nearer non-hand pixel sits inside the ball's 2x2 middle."""
    (_, _, close), cell = drawn_grip(st, pose, facing, size)
    col, row = cell["anchor"] + ball[:2]  # the numbers in the file, as the game gets them
    middle = slice(row - 1, row + 1), slice(col - 1, col + 1)
    hand = np.isin(one["part"][middle], [i for i, n in enumerate(meta["parts"]) if n in ("fistR", "openR")])
    nearer = (view.AWAY - one["depth"][middle].astype(float)) * cell["px"] > close
    return bool(ball[2] == 1 and (nearer & ~hand & (one["cover"][middle] > 127)).any())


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
                        ball = rows[d, f][note["frame"].index("ballX") :]
                        yield st, size, move, f, shot["pose"], self.shown_from(note, rows[:, f], move, facing), ball

    @staticmethod
    def shown_from(note, pictures, move, facing):
        """The side this picture shows. A sheet has some moves from fewer sides, see ``pack.side_of``."""
        other = pack.side_of(move, facing)
        mine, its = (pictures[note["facings"].index(side)][:4] for side in (facing, other))
        return other if (mine == its).all() else facing

    def test_the_ball_rides_on_the_hand_as_it_is_drawn(self):
        for cid in CAST:
            off = []
            for st, size, move, f, pose, facing, ball in self.every_frame(cid):
                (x, y, _), cell = drawn_grip(st, pose, facing, size)
                right = [round(x - cell["anchor"][0]), round(y - cell["anchor"][1])]
                if right != list(ball[:2]):
                    off.append((size, move, facing, f))
            self.assertEqual(off, [], f"{cid}: the ball is not in the hand")

    def test_a_ball_that_is_drawn_already_says_so(self):
        for cid in CAST:
            told = {(m, f) for _, _, m, f, _, _, ball in self.every_frame(cid) if ball[2] == scene.DRAWN}
            drawn = {(m, f) for _, _, m, f, pose, _, _ in self.every_frame(cid) if "ball" in pose}
            self.assertEqual(told, drawn, cid)

    def test_a_carried_ball_can_be_seen(self):
        """Leather where the file says the ball is, from every side that shows his right arm."""
        for cid in CAST:
            note = json.loads((pack.PUBLIC / f"{cid}.json").read_text())
            if "carry" not in note["moves"]:
                continue
            leather = [note["colours"]["slots"].index(n) + 1 for n in ("leather",)]
            for size in ("1", "0.64"):
                about = note["sizes"][size]
                sheet = np.array(Image.open(pack.PUBLIC / about["sheet"]))
                rows = np.array(about["frames"]["carry"]).reshape(8, -1, len(note["frame"]))
                for d, facing in enumerate(note["facings"]):
                    if facing in ("W", "NW", "SW"):
                        continue  # his body is in front of it
                    for f, (x, y, w, h, fx, fy, bx, by, _) in enumerate(rows[d]):
                        box, reach = sheet[y : y + h, x : x + w], round(8 * float(size))
                        top, left = max(fy + by - reach, 0), max(fx + bx - reach, 0)
                        ball = np.isin(box[top : fy + by + reach, left : fx + bx + reach], leather).sum()
                        self.assertGreater(ball, 12 * float(size) ** 2, f"{cid} {size} {facing} frame {f + 1}")

    def test_the_ball_never_covers_a_nearer_body_at_its_middle(self):
        self.assertTrue(FIXTURE.exists(), f"missing committed Blender sample fixture: {FIXTURE}")
        flags_seen = set()
        with np.load(FIXTURE) as data:
            for item in json.loads(str(data["manifest"])):
                cid, move, size, f, meta = item["cid"], item["move"], item["size"], item["frame"], item["meta"]
                st = preview.settings(cid)
                self.assertEqual(meta["recipe"], facts.recipe(st, move, size), f"{cid} {move}@{size} fixture stale")
                note = json.loads((pack.PUBLIC / f"{cid}.json").read_text())
                wide = len(note["frame"])
                rows = np.array(note["sizes"][f"{size:g}"]["frames"][move]).reshape(8, -1, wide)
                pose = moves.clip(move, st)[f]["pose"]
                part, cover, depth = (data[f"{item['key']}__{k}"] for k in ("part", "cover", "depth"))
                for d, facing in enumerate(note["facings"]):
                    shown = self.shown_from(note, rows[:, f], move, facing)
                    side_idx = meta["dirs"].index(shown)
                    one = {"part": part[side_idx], "cover": cover[side_idx], "depth": depth[side_idx]}
                    ball = rows[d, f][note["frame"].index("ballX") :]
                    recomputed = scene.held_ball(st, pose, view.turned(shown, pose), one, meta)
                    self.assertEqual(recomputed, [int(v) for v in ball], f"{cid} {move}@{size} {facing} f={f}")
                    flags_seen.add(int(ball[2]))
                    self.assertFalse(
                        middle_covered(st, pose, shown, size, one, meta, ball),
                        f"{cid} {move}@{size} {facing} f={f}: the ball lies on something that is in front of it",
                    )
        self.assertTrue({0, 1} <= flags_seen, f"fixture must cover both behind (0) and front (1): {flags_seen}")

        # When full local Blender samples exist in build/, verify every frame of every character too.
        for cid in CAST:
            st = preview.settings(cid)
            try:
                facts.check(cid, st, moves.names(st), view.SIZES, pack.FACINGS)
            except facts.Stale:
                continue
            wrong, loaded = [], {}
            for st, size, move, f, pose, facing, ball in self.every_frame(cid):
                if (size, move) not in loaded:
                    loaded = {(size, move): facts.load(cid, move, size, st)}
                samples, meta = loaded[size, move]
                one = facts.one(samples, meta, f, facing)
                if middle_covered(st, pose, facing, size, one, meta, ball):
                    wrong.append((size, move, facing, f))
            self.assertEqual(wrong, [], f"{cid}: the ball lies on something that is in front of it")


class Side(unittest.TestCase):
    """Bodies made of flat boards, at a known distance in front of the ball or behind it."""

    def ball(self, *boards, size=1):
        """``boards``: part, first and last column, pixels nearer than the ball, and the only row if it is one pixel.

        Columns and rows count from the ball's middle, a corner: -1 is the pixel before it and 0 the one after it.
        """
        st = preview.settings("skeleton-qb")
        pose = moves.clip("stance", st)[0]["pose"]
        (x, y, close), cell = drawn_grip(st, pose, "S", size)
        col, row = (a + round(float(v - a)) for v, a in zip((x, y), cell["anchor"]))
        w, h = cell["size"]
        one = {"part": np.zeros((h, w), np.uint8), "cover": np.zeros((h, w), np.uint8), "depth": np.zeros((h, w))}
        for part, left, right, nearer, *only in boards:
            rows = slice(row + only[0], row + only[0] + 1) if only else slice(row - 12, row + 13)
            here = rows, slice(col + left, col + right + 1)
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

    def test_its_middle_is_the_four_pixels_around_the_exported_corner(self):
        chest = JERSEY, -12, 12, -9
        for size in view.SIZES:
            for down in range(-3, 3):
                for right in range(-3, 3):
                    middle = down in (-1, 0) and right in (-1, 0)
                    front = self.ball(chest, (HELMET, right, right, 9, down), size=size)[2]
                    self.assertEqual(front, int(not middle), (size, right, down))

    def test_the_hand_that_holds_it_does_not_push_it_behind_the_chest(self):
        self.assertEqual(self.ball((JERSEY, -12, 12, -9), (FIST, -12, 1, 9))[2], 1)

    def test_with_nothing_else_behind_it_the_fingers_lie_over_the_ball(self):
        self.assertEqual(self.ball((FIST, -12, 1, 9))[2], 0)
        self.assertEqual(self.ball((FIST, -12, 1, -9))[2], 1)

    def test_in_the_open_it_is_in_front(self):
        self.assertEqual(self.ball()[2], 1)


if __name__ == "__main__":
    unittest.main()
