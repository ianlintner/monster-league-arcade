"""Puts a whole monster together from the ``look`` block of its settings file."""

from __future__ import annotations

import copy
import zlib

import numpy as np

from .parts_extra import build_extras
from .parts_head import build_head
from .parts_limbs import build_limbs
from .parts_torso import build_torso
from .shapes import ellipsoid, noise


def merge(base, extra):
    """Deep copy of ``base`` with the values of ``extra`` written over it."""
    out = copy.deepcopy(base)
    for k, v in (extra or {}).items():
        out[k] = merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else copy.deepcopy(v)
    return out


def scaled_look(settings, size):
    """The look for one sprite size. Small sizes thicken thin parts or drop detail; a ball shrinks less than a man.

    A man drawn smaller than he is built (``fit``) holds the same ball as everybody else.
    """
    ball = size**-0.6 / settings.get("fit", 1.0)
    return merge({**settings["look"], "ball": ball}, settings.get("sizes", {}).get(f"{size:g}"))


def build(look):
    """All parts as ``(joint, name, mesh)``. The order does not matter."""
    parts = build_head(look) + build_torso(look) + build_limbs(look) + build_extras(look)
    parts.append(("ball", "ball", football(look.get("ball", 1.0))))
    parts = [(j, n, m) for j, n, m in parts if len(m.f)]
    for rule in look.get("grime", []):
        soil(parts, rule)
    return parts


def football(big=1.0):
    """As long as the ball that the game throws, thirteen pixels, with two pale rings and the laces.

    It is only drawn with the man who has it.
    """
    m = ellipsoid((4.2 * big, 4.2 * big, 6.5 * big), "ball", (2.0, 1.75), (48, 32))
    m.paint("lace", lambda x, y, z: np.abs(np.abs(z) - 4.0 * big) < 0.5)
    m.paint("lace", lambda x, y, z: (np.abs(x) < 0.5) & (y > 0) & (np.abs(z) < 2.2 * big))
    return m


def seed_of(name):
    """A number of its own for every part, so that left and right are never dirty in the same places."""
    return zlib.crc32(name.encode()) % 97


def soil(parts, rule):
    """Mud, sores and bare spots: ragged blotches on the parts whose names start with ``on``.

    ``share`` of the surface is covered where the zone is strongest. The zone is a ball (``at``, ``reach``) or a band
    along the limb (``z``: where it is strongest, where it ends). ``over`` names the materials that take the dirt.
    """
    for _, name, mesh in parts:
        if not name.startswith(tuple(rule["on"])):
            continue
        c = mesh.centres()
        zone = np.ones(len(c))
        if "at" in rule:
            zone = 1 - np.linalg.norm((c - rule["at"]) / rule["reach"], axis=1)
        elif "z" in rule:
            full, end = rule["z"]
            zone = (c[:, 2] - end) / (full - end)
        blot = 0.5 + 0.5 * noise(c, rule.get("cell", 2.4), seed_of(name) + rule.get("seed", 0))
        here = blot < rule["share"] * np.clip(zone, 0, 1)
        mesh.label[here & np.isin(mesh.label.astype(str), rule["over"])] = rule["label"]
