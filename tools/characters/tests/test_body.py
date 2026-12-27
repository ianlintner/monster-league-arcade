"""The skeleton, the moves and the step from fine samples to sprite pixels."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import moves, preview, resolve, view  # noqa: E402
from monsterkit.rig import Rig  # noqa: E402

CAST = ("skeleton-qb", "zombie-lineman")


class Bones(unittest.TestCase):
    def test_limbs_keep_their_length_in_every_frame(self):
        for cid in CAST:
            st = preview.settings(cid)
            body, rig = st["body"], Rig(st["body"])
            for move in moves.names(st):
                for i, shot in enumerate(moves.clip(move, st)):
                    for facing, heading in view.HEADINGS.items():
                        j = rig.solve(moves.seen_from(shot["pose"], heading))
                        for a, b, key in (
                            ("arm", "fore", "upperArm"),
                            ("fore", "hand", "forearm"),
                            ("thigh", "shin", "thigh"),
                            ("shin", "foot", "shin"),
                        ):
                            for side in "RL":
                                gap = np.linalg.norm(j[a + side][:3, 3] - j[b + side][:3, 3])
                                self.assertAlmostEqual(gap, body[key], 3, f"{cid} {move} {i} {facing} {a}{side}")

    def test_nothing_sinks_into_the_ground(self):
        for cid in CAST:
            st = preview.settings(cid)
            rig, boots, palm = Rig(st["body"]), st["look"]["boots"], st["look"]["hands"]["palm"][2]
            for move in moves.names(st):
                for i, shot in enumerate(moves.clip(move, st)):
                    j = rig.solve(shot["pose"])
                    low = {f"hand{s}": (j["hand" + s] @ [0, 0, -0.9 * palm, 1])[2] for s in "RL"}
                    for s in "RL":
                        ends = (boots["forward"] + k * boots["size"][1] / 2 for k in (-1, 1))
                        low["foot" + s] = min((j["foot" + s] @ [0, y, -boots["ankle"], 1])[2] for y in ends)
                    low |= {"head": j["head"][2, 3] - 1, "hips": j["pelvis"][2, 3] - 3}
                    for part, z in low.items():
                        self.assertGreater(z, -4.0, f"{cid} {move} frame {i + 1}: {part} is under the ground")


class Clips(unittest.TestCase):
    def test_every_move_has_eight_to_twelve_frames(self):
        for cid in CAST:
            st = preview.settings(cid)
            for move in moves.names(st):
                self.assertIn(len(moves.clip(move, st)), range(8, 13), f"{cid} {move}")

    def test_run_is_the_same_step_on_the_other_foot(self):
        clip = moves.clip("run", preview.settings("skeleton-qb"))
        for i in range(4):
            a, b = clip[i]["pose"], clip[i + 4]["pose"]
            self.assertEqual(a["footR"], b["footL"])
            self.assertAlmostEqual(a["pelvis"]["yaw"], -b["pelvis"]["yaw"])

    def test_helmet_does_not_turn_while_running(self):
        for cid in CAST:
            st = preview.settings(cid)
            turns = [Rig(st["body"]).solve(s["pose"])["head"][:3, :3] for s in moves.clip("run", st)]
            for t in turns:
                np.testing.assert_allclose(t, turns[0], atol=1e-9)

    def test_side_view_changes_fade_out_from_behind(self):
        pose = moves.stance_pose({"stance": "passer"})
        self.assertEqual(moves.seen_from(pose, 0), {k: v for k, v in pose.items() if k != "side"})
        self.assertLess(moves.seen_from(pose, 90)["footR"]["x"], pose["footR"]["x"])

    def test_boots_stay_apart_when_running_at_us_at_an_angle(self):
        for cid in CAST:
            st = preview.settings(cid)
            rig, boot = Rig(st["body"]), st["look"]["boots"]["size"][0]
            for facing in ("SW", "SE"):
                right = view.basis(facing, st["camera"])[0]
                for i, shot in enumerate(moves.clip("run", st)):
                    j = rig.solve(moves.seen_from(shot["pose"], view.HEADINGS[facing]))
                    gap = abs(right @ (j["footR"][:3, 3] - j["footL"][:3, 3]))
                    self.assertGreater(gap, 0.9 * boot, f"{cid} {facing} frame {i + 1}: one boot hides the other")


class Pixels(unittest.TestCase):
    def test_lumps_land_on_whole_pixels(self):
        st = preview.settings("skeleton-qb")
        j = Rig(st["body"]).solve(moves.clip("run", st)[2]["pose"])
        for facing in view.HEADINGS:
            b, cell = view.basis(facing, st["camera"]), view.cell(st, 1.0)
            for lead, shift in (("chest", 0.0), ("head", 0.5)):
                x, y, _ = view.to_pixels(j[lead][:3, 3] + view.snap(j, b, cell, view.SNAP)[lead], b, cell)[0]
                for v in (x - shift, y):
                    self.assertAlmostEqual(v, round(v), 6)

    def sampled(self, label, part=None):
        h, w = label.shape
        return {
            "label": label,
            "part": np.ones((h, w), int) if part is None else part,
            "normal": np.tile([0, 0, 1.0], (h, w, 1)),
            "light": np.ones((h, w)),
            "sky": np.ones((h, w)),
            "depth": np.zeros((h, w)),
        }

    def test_thin_line_never_breaks_and_hardly_ever_doubles(self):
        zoom, kit, seam = 16, resolve.INDEX["kit"], resolve.INDEX["seam"]
        for size in view.SIZES:
            wide, seen = round(0.7 * size * zoom), []
            for start in range(3 * zoom, 5 * zoom):
                label = np.full((zoom, 10 * zoom), kit)
                label[:, start : start + wide] = seam
                got = resolve.resolve(self.sampled(label), zoom, resolve.weights(size=size))["label"][0]
                seen.append(int((got == seam).sum()))
            self.assertGreaterEqual(min(seen), 1, f"size {size}")
            self.assertLessEqual(np.mean(seen), 1.1, f"size {size}")

    def test_winner_decides_the_light(self):
        zoom = 4
        label = np.full((zoom, zoom), resolve.INDEX["kit"])
        label[:, 3:] = resolve.INDEX["bone"]
        s = self.sampled(label)
        s["light"][:, 3:] = 0.0
        got = resolve.resolve(s, zoom, resolve.weights())
        self.assertEqual(got["label"][0, 0], resolve.INDEX["kit"])
        self.assertEqual(got["light"][0, 0], 255)


if __name__ == "__main__":
    unittest.main()
