"""The one skeleton every monster shares. Pure numpy, so it runs in Blender and in tests.

Units are final pixels at full size. The body faces +Y, its right hand is +X, up is +Z.
Limbs hang along -Z at rest. All angles are degrees:

* ``lean`` tips a body part forward, ``roll`` tips it to its right, ``yaw`` turns it left
* ``swing`` / ``hip`` bring a limb forward, ``out`` / ``splay`` take it away from the body
* ``elbow`` / ``knee`` bend, ``toe`` lifts the toes, ``heel`` lifts the heel about the ball
"""

from __future__ import annotations

import numpy as np

SIDES = (("R", 1.0), ("L", -1.0))


def rx(a):
    c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], float)


def ry(a):
    c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], float)


def rz(a):
    c, s = np.cos(np.radians(a)), np.sin(np.radians(a))
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], float)


def turn(part):
    """Rotation of a trunk part (pelvis, chest, head) from lean, roll and yaw."""
    return rz(part.get("yaw", 0)) @ rx(-part.get("lean", 0)) @ ry(part.get("roll", 0))


def frame(rot, pos):
    m = np.eye(4)
    m[:3, :3] = rot
    m[:3, 3] = pos
    return m


def _unit(v):
    n = np.linalg.norm(v)
    return v / n if n > 1e-9 else np.array([0.0, 0.0, 1.0])


def two_bone(start, target, upper, lower, pole, bend_front):
    """Rotations of two bones that reach ``target`` from ``start``.

    The middle joint moves towards ``pole``. ``bend_front`` is +1 when that joint is on the front
    of the limb (a knee) and -1 when it is on the back (an elbow).
    """
    to = np.asarray(target, float) - start
    dist = np.clip(np.linalg.norm(to), abs(upper - lower) + 1e-3, upper + lower - 1e-3)
    axis = _unit(to)
    side = np.asarray(pole, float) - axis * np.dot(pole, axis)
    side = _unit(side)
    along = (upper**2 - lower**2 + dist**2) / (2 * dist)
    height = np.sqrt(max(upper**2 - along**2, 0.0))
    mid = start + axis * along + side * height
    end = start + axis * dist

    def basis(a, b):
        down = _unit(b - a)
        front = side * bend_front
        front = _unit(front - down * np.dot(front, down))
        z = -down
        return np.stack([np.cross(front, z), front, z], axis=1)

    return basis(start, mid), basis(mid, end), mid, end


class Rig:
    """Turns a pose (plain numbers) into one 4x4 frame per joint."""

    def __init__(self, body):
        self.b = dict(body)
        self.leg = body["thigh"] + body["shin"]
        self.arm = body["upperArm"] + body["forearm"]

    def solve(self, pose):
        b = self.b
        out = {}
        p = pose["pelvis"]
        stand = b["ankle"] + self.leg
        pos = np.array([p.get("x", 0), p.get("y", 0), stand / self.leg + p.get("z", 0)]) * self.leg
        rot = turn(p)
        pos[2] += b.get("lie", 0) * (1 - rot[2, 2]) if rot[2, 2] < 1 else 0  # a thick body lies higher
        out["pelvis"] = frame(rot, pos)

        chest = rot @ turn(pose.get("chest", {}))
        if "meet" in p:  # against another man: the pads come up to the line where both meet, the hips follow
            front = rot @ [0, 0, b["waist"]] + chest @ [0, b.get("deep", 6), b["shoulderZ"]]
            pos[1] = b["reach"] + p["meet"] - front[1]
            out["pelvis"] = frame(rot, pos)
        waist = pos + rot @ np.array([0, 0, b["waist"]])
        out["chest"] = frame(chest, waist)
        out["belly"] = frame(rot @ turn(_scaled(pose.get("chest", {}), 0.5)), waist)

        neck = waist + chest @ np.array([0, b["neckY"], b["neckZ"]])
        head = pose.get("head", {})
        base = chest if head.get("free") else np.eye(3)
        hrot = base @ turn(head)
        lift = np.array([head.get("right", 0), head.get("fwd", 0), head.get("up", 0)])
        if "meet" in p:  # no face crosses that line, and it gives way to the other one, as far as the neck may bend
            nose = neck + hrot @ (lift + [0, b.get("face", 7.5), 4.0])
            give = np.array([p["pass"] - nose[0], min(b["reach"] - 1.0 - nose[1], 0), 0])
            neck = neck + np.clip(give, -p["bend"], p["bend"])
        out["head"] = frame(hrot, neck + hrot @ lift)
        jaw = np.array([0, b.get("jawY", 1.0), b.get("jawZ", 1.6)])
        out["jaw"] = frame(hrot @ rx(-head.get("jaw", 0)), neck + hrot @ (lift + jaw))

        for name, s in SIDES:
            self._arm(out, pose, name, s, waist, chest, pos)
            self._leg(out, pose, name, s, pos, rot)
        if "ball" in pose:
            out["ball"] = self._ball(out, pose["ball"], pose.get("armR", {}))
        if b.get("tail"):
            self._tail(out, pose)
        return out

    def _tail(self, out, pose):
        """Three lengths of loose cloth. ``tail`` in a pose: how far it lifts, how much it waves, and when.

        The body says where it is tied (``knot``: a joint and a point on it) and ``wind``, how far to his left it flies,
        so that it shows from all sides.
        """
        lift, wave, when = pose.get("tail", (24, 8, 0))
        n, wind = self.b["tail"], self.b.get("wind", 0)
        joint, *point = self.b["knot"]
        at = (out[joint] @ np.array([*point, 1.0]))[:3]
        for k in range(3):
            a = lift + wave * np.sin(when - 1.2 * k) + 4 * k
            drop = np.clip((at[2] - 0.8) / n, -0.2, 1)  # it lies on the ground, never in it
            a = max(a, np.degrees(np.arccos(drop)))
            m = rz(-wind + 1.2 * wave * np.sin(when - 1.1 * k)) @ rx(-a)
            out[f"tail{k}"] = frame(m, at)
            at = at + m @ np.array([0, 0, -n])

    def _ball(self, out, how, arm):
        """A ball in the drawing. Its long axis is its Z.

        ``tuck``: in the crook of the right arm, where the arm says (``ball``: inwards, in front of it, and down in
        forearm lengths). ``belly``: across the belly, under both arms. ``palm``: in the right hand. ``both``: between
        two open hands.
        """
        if how == "tuck":
            x, y, z = arm.get("ball", (-3.0, 2.8, -0.60))
            return out["foreR"] @ frame(rx(8), [x, y, z * self.b["forearm"]])
        if how == "belly":
            deep = self.b.get("belly", 7.0)
            return out["chest"] @ frame(ry(78), [1.0, deep, 3.2])
        if how == "palm":
            return out["handR"] @ frame(rx(70), [0, 2.4, -5.0])
        middle = np.mean([(out["hand" + n] @ [0, 1.6, -5.0, 1])[:3] for n in "RL"], 0)
        return frame(out["chest"][:3, :3] @ rx(60), middle)

    def _arm(self, out, pose, name, s, waist, chest, hips):
        b, a = self.b, pose["arm" + name]
        shrug = a.get("shrug", 0)
        joint = waist + chest @ np.array([s * b["shoulderX"], b["shoulderY"], b["shoulderZ"] + shrug])
        if "plant" in a:  # palm on the ground, measured from below the hips
            x, y = a["plant"]
            level = rz(pose["pelvis"].get("yaw", 0)) @ np.array([s * x, y, 0]) * self.arm
            goal = np.array([hips[0], hips[1], 0]) + level + [0, 0, a.get("high", 0.12) * self.arm]
            pole = np.array([s * a.get("poleX", 0.7), a.get("poleY", -0.4), a.get("poleZ", 0.8)])
            up, low, elbow, wrist = two_bone(joint, goal, b["upperArm"], b["forearm"], pole, -1)
        elif "touch" in a:  # a palm on whoever stands in front: across, beyond the line where both meet, and up
            x, y, z = a["touch"]  # in pixels, because the spot belongs to the other man, whoever he is
            goal = np.array([s * x, b["reach"] + y, z])
            pole = np.array([s * a.get("poleX", 0.8), a.get("poleY", -0.5), a.get("poleZ", -0.6)])
            up, low, elbow, wrist = two_bone(joint, goal, b["upperArm"], b["forearm"], pole, -1)
        elif "reach" in a:
            goal = waist + chest @ (np.array(a["reach"]) * [s, 1, 1] * self.arm + [0, 0, b["shoulderZ"]])
            pole = chest @ np.array([s * a.get("poleX", 0.6), a.get("poleY", -0.6), a.get("poleZ", -0.6)])
            up, low, elbow, wrist = two_bone(joint, goal, b["upperArm"], b["forearm"], pole, -1)
        else:
            up = chest @ rx(a.get("swing", 0)) @ ry(-s * a.get("out", 0)) @ rz(s * a.get("twist", 0))
            low = up @ rx(a.get("elbow", 0))
            elbow = joint + up @ np.array([0, 0, -b["upperArm"]])
            wrist = elbow + low @ np.array([0, 0, -b["forearm"]])
        hand = low @ rx(a.get("wrist", 0)) @ rz(s * a.get("palm", 0)) @ ry(-s * a.get("cock", 0))
        tips = (wrist + hand @ np.array([0, 0, -b.get("hand", 0)]))[2]  # how high the finger tips are
        flat = "plant" in a and a.get("high", 0.12) < 0.2
        if tips < 0 and not flat:  # no hand goes through the ground: the wrist comes up, the elbow stays on its side
            goal = wrist - [0, 0, tips]
            up, low, elbow, wrist = two_bone(joint, goal, b["upperArm"], b["forearm"], elbow - joint, -1)
            hand = low @ rx(a.get("wrist", 0)) @ rz(s * a.get("palm", 0)) @ ry(-s * a.get("cock", 0))
        if flat:  # it lies on the grass, fingers the way the forearm points
            along = _unit(np.array([*(wrist - elbow)[:2], 0.0]) + [s * 1e-3, 0, 0])
            hand = np.stack([np.cross([0, 0, -1.0], -along), [0, 0, -1.0], -along], axis=1)
        out["arm" + name] = frame(up, joint)
        out["fore" + name] = frame(low, elbow)
        out["hand" + name] = frame(hand, wrist)
        # A pad follows the arm part of the way up, and swings on its own a little.
        down = chest.T @ (up @ np.array([0, 0, -1.0]))
        raise_out = np.degrees(np.arcsin(np.clip(s * down[0], -1, 1)))
        raise_fwd = np.degrees(np.arcsin(np.clip(down[1], -1, 1)))
        pad = pose.get("pads", {})
        roll = 0.42 * max(raise_out - 10, -10) + pad.get("flap", 0)
        prot = chest @ rx(0.3 * raise_fwd + pad.get("rock", 0)) @ ry(-s * roll)
        pj = waist + chest @ np.array([s * b["padX"], b["padY"], b["padZ"] + shrug + pad.get("lift", 0)])
        out["pad" + name] = frame(prot, pj)

    def _leg(self, out, pose, name, s, pos, rot):
        b = self.b
        hip = pos + rot @ np.array([s * b["hipX"], 0, b.get("hipZ", 0)])
        if "foot" + name in pose:
            f = pose["foot" + name]
            foot = rz(-s * f.get("turn", 0)) @ rx(f.get("toe", 0) - f.get("heel", 0))
            flat = np.array([s * f["x"], f["y"], f.get("z", 0)]) * self.leg + [0, 0, b["ankle"]]
            ball = np.array([0, b["ball"], -b["ankle"]])
            goal = flat
            if f.get("heel", 0) > 0:
                level = rz(-s * f.get("turn", 0))
                goal = flat + level @ ball - foot @ ball
            pole = rz(-s * f.get("knee", 12)) @ np.array([0, 1.0, 0.25])
            if f.get("poleZ"):
                pole = pole + np.array([0, 0, f["poleZ"]])
            up, low, knee, ankle = two_bone(hip, goal, b["thigh"], b["shin"], pole, 1)
        else:
            g = pose["leg" + name]
            up = rot @ rx(g.get("hip", 0)) @ ry(-s * g.get("splay", 6)) @ rz(-s * g.get("turn", 8))
            low = up @ rx(-g.get("knee", 0))
            knee = hip + up @ np.array([0, 0, -b["thigh"]])
            ankle = knee + low @ np.array([0, 0, -b["shin"]])
            foot = low @ rx(g.get("toe", 0))
        out["thigh" + name] = frame(up, hip)
        out["shin" + name] = frame(low, knee)
        out["foot" + name] = frame(foot, ankle)


def _scaled(part, k):
    return {a: v * k for a, v in part.items() if isinstance(v, (int, float))}
