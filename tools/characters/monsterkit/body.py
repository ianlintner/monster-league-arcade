"""Puts a whole monster together from the ``look`` block of its settings file."""

from __future__ import annotations

import copy

from .parts_head import build_head
from .parts_limbs import build_limbs
from .parts_torso import build_torso


def merge(base, extra):
    """Deep copy of ``base`` with the values of ``extra`` written over it."""
    out = copy.deepcopy(base)
    for k, v in (extra or {}).items():
        out[k] = merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else copy.deepcopy(v)
    return out


def scaled_look(settings, size):
    """The look for one sprite size. Small sizes may thicken thin parts or drop detail."""
    return merge(settings["look"], settings.get("sizes", {}).get(f"{size:g}"))


def build(look, settings):
    """All parts as ``(joint, name, mesh)``. The order does not matter."""
    parts = build_head(look) + build_torso(look, settings.get("number")) + build_limbs(look)
    return [(j, n, m) for j, n, m in parts if len(m.f)]
