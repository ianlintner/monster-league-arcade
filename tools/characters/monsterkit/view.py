"""The camera: eight headings, one tilt, light from the top left, and parts held to whole pixels."""

from __future__ import annotations

import numpy as np

from .rig import rz

# Degrees clockwise on screen from "running up the picture".
HEADINGS = {"S": 180, "SE": 135, "E": 90, "NE": 45, "N": 0, "NW": -45, "W": -90, "SW": -135}
ROUND = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]  # eighths of a turn, clockwise from up the screen
SIZES = [1, 0.88, 0.76, 0.64]  # drawn sizes for distance, each one sampled on its own
AWAY = 300  # from the camera to the body's origin
# Rigid lumps that move by whole pixels only, so their pixels do not boil while they travel.
SNAP = {
    "head~": ["head", "jaw"],
    "chest": ["chest", "belly"],
    "pelvis": ["pelvis"],
    "padR": ["padR"],
    "padL": ["padL"],
    "handR": ["handR"],
    "handL": ["handL"],
    "ball": ["ball"],
    "footR": ["footR"],
    "footL": ["footL"],
}


def cell(settings, size):
    """Working area in final pixels, where the point under the feet sits, and pixels per unit."""
    w, h, ax, ay = settings["camera"].get("cell", [120, 112, 60, 84])
    even = lambda v: int(np.ceil(v * size / 2) * 2)
    return {"size": [even(w), even(h)], "anchor": [even(ax), even(ay)], "px": size * settings.get("fit", 1.0)}


def basis(direction, camera):
    """Rows are the picture's right, up and towards-the-viewer, in the monster's own space."""
    r = rz(HEADINGS[direction])
    e = np.radians(camera["tilt"])
    right, ahead, up = r @ [1, 0, 0], r @ [0, 1, 0], np.array([0, 0, 1.0])
    return np.stack([right, ahead * np.sin(e) + up * np.cos(e), -(ahead * np.cos(e) - up * np.sin(e))])


def turned(direction, pose):
    """The side a frame is drawn from. ``spin`` turns the whole man to his right, in eighths.

    So the pictures of a man who whirls round are those of his other sides, and the sheet keeps each one only once.
    """
    return ROUND[(ROUND.index(direction) + pose.get("spin", 0)) % len(ROUND)]


def to_pixels(points, b, cell_):
    """Points in the monster's space to pixel positions (x right, y down) and closeness."""
    p = np.atleast_2d(points) @ b.T * cell_["px"]
    ax, ay = cell_["anchor"]
    return np.stack([ax + p[:, 0], ay - p[:, 1], p[:, 2]], 1)


def snap(joints, b, cell_, groups):
    """Small shifts, in the picture plane, that put each lump on a whole pixel.

    A lump whose name ends in ``~`` sits on a pixel's middle sideways, so a face gets a centre column.
    """
    out = {}
    for lead, members in groups.items():
        if lead.rstrip("~") not in joints:  # no ball in the drawing
            continue
        half = np.array([0.5 if lead.endswith("~") else 0.0, 0.0])
        p = (b @ joints[lead.rstrip("~")][:3, 3] * cell_["px"])[:2]
        shift = (np.round(p - half) + half - p) / cell_["px"]
        move = b[0] * shift[0] + b[1] * shift[1]
        for m in members:
            out[m] = move
    return out


def placed(joints, b, cell_, settings):
    """The joints where they are drawn: every lump nudged onto whole pixels."""
    nudge = snap(joints, b, cell_, settings.get("snap", SNAP))
    out = {k: m.copy() for k, m in joints.items()}
    for k, shift in nudge.items():
        out[k][:3, 3] += shift
    return out


def closeness(depth, cell_):
    """Sampled depth on the scale of ``to_pixels``: how much nearer than the body's origin, in pixels."""
    return (AWAY - depth.astype(float)) * cell_["px"]


def camera_matrix(b, cell_):
    (w, h), (ax, ay), size = cell_["size"], cell_["anchor"], cell_["px"]
    centre = b[0] * (-(ax - w / 2) / size) + b[1] * ((ay - h / 2) / size) + b[2] * AWAY
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = b[0], b[1], b[2], centre
    return m


def sun_matrix(b, light):
    z = np.array(light, float) @ b
    z /= np.linalg.norm(z)
    x = np.cross([0.3, 0.2, 1.0], z)
    x /= np.linalg.norm(x)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2] = x, np.cross(z, x), z
    return m
