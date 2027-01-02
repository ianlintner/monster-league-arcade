"""What only one monster has. These parts tell him from all the others, even in plain black."""

from __future__ import annotations

import numpy as np

from .shapes import block, spike, tube


def build_extras(look):
    parts = []
    for x in look.get("extras", []):
        parts += {"crest": crest, "cloth": cloth, "axe": axe}[x["kind"]](x)
    return parts


def crest(x):
    """A tall mohawk in uneven tufts, from the forehead to the neck, combed back."""
    out, (_, cy, cz), (ry, rz) = [], x["centre"], x["size"]
    for i, (deg, tall) in enumerate(x["tufts"]):
        a = np.radians(deg)
        d = np.array([0.10 * (-1) ** i, np.cos(a), np.sin(a)])
        foot = [0, cy + 0.88 * ry * np.cos(a), cz + 0.88 * rz * np.sin(a)]
        tuft = spike(foot, d, x["thick"], tall, "hair", 10, x.get("bend", 0.35))
        tuft.v[:, 0] *= x.get("flat", 0.62)
        out.append(("head", "crest", tuft))
    return out


def cloth(x):
    """A long torn scarf or a towel: three lengths of cloth, each on a joint of its own, and a roll round the neck."""
    w, thin, long, label = x["wide"], x["thin"], x["long"], x.get("label", "scarf")
    out = []
    if x.get("neck"):
        a = np.linspace(0, 2 * np.pi, 28)
        rx, ry, z = x["neck"]
        ring = np.stack([rx * np.cos(a), ry * np.sin(a) + x.get("neckY", 0), z + 0.5 * np.cos(a)], 1)
        out.append(("chest", "scarf", tube(ring, x["roll"], label, 12)))
    for k in range(3):
        wide = w * (1 + 0.12 * k)
        m = block((wide, thin, long * 1.16), label, 3.2, (40, 24)).move(z=-long / 2)
        m.paint(x.get("fold", "fold"), lambda px, py, pz: np.abs(px - 0.16 * wide) < 0.42)
        if k == 2:  # torn into two tails
            m.cut(lambda px, py, pz: (pz < -0.55 * long) & (np.abs(px + 0.1 * wide) < 0.12 * wide * (-pz / long)))
        out.append((f"tail{k}", "scarf", m))
    return out


def axe(x):
    """A hatchet, stuck in the helmet for good: the blade is in, the handle sticks out."""
    foot, tip = np.array(x["foot"], float), np.array(x["tip"], float)
    along = (tip - foot) / np.linalg.norm(tip - foot)
    handle = tube([foot, (foot + tip) / 2 + [0, 0, 0.4], tip], [x["thick"], x["thick"], x["thick"] * 1.25], "wood", 12)
    side = np.cross(along, x.get("flat", [0, 1, 0]))
    side /= np.linalg.norm(side)
    blade = block(x["blade"], "metal", 3.4, (36, 20))  # across: thickness, along the edge, from edge to back
    up = np.cross(side, along)
    blade.v = blade.v @ np.stack([up, along, side]) + foot + along * x.get("up", 1.5) - side * x["blade"][2] * 0.3
    return [("head", "axe", handle), ("head", "blade", blade)]
