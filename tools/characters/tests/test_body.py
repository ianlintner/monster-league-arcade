"""The skeleton, the moves and the step from fine samples to sprite pixels."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from monsterkit import body, moves, parts_limbs, preview, resolve, view  # noqa: E402
from monsterkit.rig import Rig  # noqa: E402

CAST = ("skeleton-runner", "skeleton-qb", "skeleton-defender", "zombie-runner", "zombie-lineman", "zombie-defender")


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


class Cloth(unittest.TestCase):
    def test_torn_trousers_end_in_a_zigzag_and_show_the_knee(self):
        look = preview.settings("zombie-lineman")["look"]["legs"]
        hem, ragged, _ = look["torn"]
        parts = {name: m for _, name, m in parts_limbs.legs(look, "R", 1)}
        thigh = parts["thighR"]
        z = thigh.centres()[:, 2]
        self.assertGreater(z.min(), hem)
        round_the_hem = [
            z[np.abs(np.degrees(np.arctan2(*thigh.centres()[:, 1::-1].T)) - a) < 6].min() for a in range(-170, 171, 10)
        ]
        self.assertGreater(max(round_the_hem) - min(round_the_hem), 0.6 * ragged)
        self.assertEqual(
            {str(n) for n in np.unique(parts["kneeR"].label)}, {str(parts_limbs.ellipsoid([1] * 3, "skin").label[0])}
        )


class Football(unittest.TestCase):
    def test_it_is_the_same_ball_in_the_hand_of_a_man_drawn_smaller(self):
        """The game throws one ball, whoever had it: ``fit`` shrinks the man and not the football."""
        st = preview.settings("skeleton-qb")
        for size in view.SIZES:
            full, small = (body.scaled_look({**st, "fit": fit}, size)["ball"] * size * fit for fit in (1.0, 0.8))
            self.assertAlmostEqual(small, full, msg=f"at {size:g}")


class Clips(unittest.TestCase):
    def test_strides_have_eight_frames_and_nothing_is_longer_than_twelve(self):
        for cid in CAST:
            st = preview.settings(cid)
            for move in moves.names(st):
                count = len(moves.clip(move, st))
                fewest = 8 if move in moves.MOVES else 4  # the first seven keep their old smoothness
                self.assertIn(count, range(fewest, 13), f"{cid} {move}")
                if move in moves.STRIDES:
                    self.assertEqual(count, 8, f"{cid} {move}: he would fall out of step with the run")

    def test_everybody_has_the_moves_of_his_job(self):
        everyone = {"stance", "run", "carry", "dive", "fall", "trip", "slam", "getup", "pushup", "celebrate"}
        jobs = {
            "quarterback": {"throw", "give", "stiffarm", "engage", "push", "pushed"},
            "runner": {"take", "catch", "catchover", "stiffarm", "breaktackle", "give", "throw"},
            "lineman": {"line", "explode", "engage", "push", "pushed", "pancake"},
            "defender": {"line", "explode", "engage", "push", "pushed", "pancake"},
        }
        for cid in CAST:
            st = preview.settings(cid)
            has = set(moves.names(st))
            heavy = st["role"] in ("lineman", "defender")  # their sheets need not hold the ball moves
            self.assertLessEqual(everyone - ({"carry"} if heavy else set()), has, cid)
            self.assertLessEqual(jobs[st["role"]], has, cid)

    def test_a_run_with_the_ball_keeps_the_legs_of_the_run(self):
        """So the game can change between them in the middle of a stride."""
        for cid in CAST:
            st = preview.settings(cid)
            run = moves.clip("run", st)
            for move in moves.STRIDES & set(moves.names(st)):
                for i, shot in enumerate(moves.clip(move, st)):
                    for part in ("footR", "footL", "legR", "legL"):
                        self.assertEqual(
                            shot["pose"].get(part), run[i]["pose"].get(part), f"{cid} {move} frame {i + 1}"
                        )

    def test_he_gets_up_from_exactly_where_he_lay(self):
        """The game plays the one straight after the other, so the last picture and the next first match."""
        for cid in CAST:
            st = preview.settings(cid)
            for down, up in (("fall", "getup"), ("slam", "getup"), ("trip", "pushup")):
                first, last = moves.clip(up, st)[0]["pose"], moves.clip(down, st)[-1]["pose"]
                self.assertEqual(first, last, f"{cid}: {up} does not start where {down} ends")

    def test_a_man_who_shows_the_ball_his_own_way_does_so_in_every_move(self):
        for cid in CAST:
            st = preview.settings(cid)
            own = st["moves"].get("carry", {}).get("show", {})
            for move in moves.names(st) if own else ():
                for i, shot in enumerate(moves.clip(move, st)):
                    for side, more in own.items() if shot["pose"].get("ball") == "tuck" else ():
                        arm = shot["pose"].get(side, {}).get("armR", {})
                        self.assertEqual({k: arm.get(k) for k in more}, more, f"{cid} {move} frame {i + 1}")

    def test_the_run_with_the_ball_goes_on_unchanged_in_the_moves_that_end_in_it(self):
        """The game changes into carry in the middle of a stride: the arm and the ball must not jump."""
        joins = {"take": (5, 6, 7), "catchover": (6, 7), "breaktackle": (6, 7), "stiffarm": (0, 7)}
        for cid in CAST:
            st = preview.settings(cid)
            has = set(moves.names(st))
            for move in joins.keys() & has if "carry" in has else ():
                clip, carry = moves.clip(move, st), moves.clip("carry", st)
                for i in joins[move]:
                    self.assertEqual(clip[i]["pose"], carry[i]["pose"], f"{cid} {move} frame {i + 1}")

    def test_run_is_the_same_step_on_the_other_foot(self):
        clip = moves.clip("run", preview.settings("skeleton-qb"))
        for i in range(4):
            a, b = clip[i]["pose"], clip[i + 4]["pose"]
            self.assertEqual(a["footR"], b["footL"])
            self.assertAlmostEqual(a["pelvis"]["yaw"], -b["pelvis"]["yaw"])

    def test_moves_that_end_on_their_feet_end_in_the_own_stance(self):
        for cid in CAST:
            st = preview.settings(cid)
            rig, stands = Rig(st["body"]), moves.clip("stance", st)[0]["pose"]
            for move in {"throw", "dive", "getup", "pushup", "pancake"} & set(moves.names(st)):
                last, own = rig.solve(moves.clip(move, st)[-1]["pose"]), rig.solve(stands)
                for joint in ("handR", "handL", "footR", "footL"):
                    way = np.linalg.norm(last[joint][:3, 3] - own[joint][:3, 3])
                    self.assertLess(way, 0.3 * rig.leg, f"{cid} {move}: {joint} jumps when he stands again")

    def test_a_standing_body_shows_its_broad_side_on_every_diagonal(self):
        for cid in CAST:
            st = preview.settings(cid)
            rig, shot = Rig(st["body"]), moves.clip("stance", st)[0]
            faces = {}
            for d in ("SE", "SW", "NE", "NW"):
                chest = rig.solve(moves.seen_from(shot["pose"], view.HEADINGS[d]))["chest"]
                ahead, viewer = chest[:2, :2] @ [0, 1], view.basis(d, st["camera"])[2][:2]
                faces[d] = float(ahead @ viewer / np.linalg.norm(ahead) / np.linalg.norm(viewer))
            self.assertGreater(min(faces["SE"], faces["SW"]), 0.7, f"{cid} hides his chest: {faces}")
            self.assertLess(max(faces["NE"], faces["NW"]), -0.7, f"{cid} hides his back: {faces}")

    def test_ground_per_run_cycle_is_what_a_planted_foot_covers(self):
        for cid in CAST:
            st = preview.settings(cid)
            rig, clip = Rig(st["body"]), moves.clip("run", st)
            back = [st.get("fit", 1.0) * rig.solve(shot["pose"])["footR"][1, 3] for shot in clip[:3]]
            per_frame = moves.ground_per_cycle(st) / len(clip)
            self.assertLess(abs((back[0] - back[2]) / 2 - per_frame), 0.05 * rig.leg, f"{cid} would slide")

    def test_helmet_does_not_turn_while_running(self):
        for cid in CAST:
            st = preview.settings(cid)
            turns = [Rig(st["body"]).solve(s["pose"])["head"][:3, :3] for s in moves.clip("run", st)]
            for t in turns:
                np.testing.assert_allclose(t, turns[0], atol=1e-9)

    def test_side_view_changes_fade_out_from_behind(self):
        pose = moves.stance_pose({"stance": "passer"})
        plain = {k: v for k, v in pose.items() if k != "back"}  # what shows from behind alone is its own matter
        self.assertEqual(
            moves.seen_from(plain, 0), {k: v for k, v in plain.items() if k not in ("side", "front", "other")}
        )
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
            "grain": np.zeros((h, w)),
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
