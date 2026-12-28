"""Light to colour: turns resolved pixels into palette slots, draws the lines, tidies the clusters."""

from __future__ import annotations

import numpy as np

from .resolve import INDEX

CLEAR, INK = 0, 1  # clear, and the near-black of outlines, cavities and deep gaps


def shift(a, dy, dx, fill=0):
    """Neighbour lookup: the value at (y + dy, x + dx) for every pixel."""
    out = np.full_like(a, fill)
    h, w = a.shape[:2]
    ys, yd = slice(max(dy, 0), h + min(dy, 0)), slice(max(-dy, 0), h + min(-dy, 0))
    xs, xd = slice(max(dx, 0), w + min(dx, 0)), slice(max(-dx, 0), w + min(-dx, 0))
    out[yd, xd] = a[ys, xs]
    return out


CROSS = ((-1, 0), (1, 0), (0, -1), (0, 1))
RING = CROSS + ((-1, -1), (-1, 1), (1, -1), (1, 1))


def brightness(facts, lamp):
    """One number per pixel, near 0 in the dark and near 1 in the light.

    The weights were read off painted figures: the key light from the top left counts, but so does
    how squarely a surface faces us. That is what makes pads look inked instead of moulded.
    """
    n = facts["normal"].astype(float) / 127
    light, sky = facts["light"] / 255.0, facts["sky"] / 255.0
    side, up, face = n[..., 0], n[..., 1], n[..., 2]
    return (
        lamp["base"]
        + lamp["key"] * light
        + lamp["sky"] * sky
        + lamp["side"] * side
        + lamp["up"] * up
        + lamp["face"] * face
    )


def gloss(facts, lamp):
    """Extra light for hard surfaces: a small hot spot at the top left, a thin glow on the dark rim."""
    n = facts["normal"].astype(float) / 127
    to_lamp = np.array(lamp["from"], float) / np.linalg.norm(lamp["from"])
    half = to_lamp + [0, 0, 1]
    hot = np.clip(n @ (half / np.linalg.norm(half)), 0, 1) ** lamp["tight"]
    rim = np.clip(-(n @ to_lamp) - 0.1, 0, 1) * np.clip(1 - n[..., 2], 0, 1) ** 1.5
    return lamp["shine"] * hot * (facts["light"] > 40) + lamp["rim"] * rim


def calm(v, facts, amount):
    """Even out the light inside each part, so thin bones do not sparkle along their length."""
    same = [(shift(facts["part"], *d) == facts["part"]) & (shift(facts["label"], *d) == facts["label"]) for d in RING]
    total = sum(np.where(s, shift(v, *d), 0.0) for s, d in zip(same, RING))
    n = sum(s.astype(int) for s in same)
    return np.where(n > 0, v * (1 - amount) + amount * total / np.maximum(n, 1), v)


def behind(facts, tilt, px):
    """How far each pixel lies behind the middle of the body, along the ground."""
    solid = facts["cover"] > 127
    e, rows = np.radians(tilt), np.arange(solid.shape[0])[:, None]
    away = facts["depth"].astype(float) * np.cos(e) - rows / px * np.sin(e)
    return np.where(solid, away - np.median(away[solid]) if solid.any() else 0.0, 0.0)


def paint(facts, style, parts=()):
    """Slot number for every covered pixel."""
    v = calm(brightness(facts, style["lamp"]), facts, style.get("calm", 0.0))
    if "behind" in facts:  # the far arm and leg step back into the shade
        v = v - np.clip((facts["behind"] - style["far"]["free"]) * style["far"]["slope"], 0, style["far"]["most"])
    for start, more in style.get("partBias", {}).items():
        ids = [i for i, n in enumerate(parts) if n.startswith(start)]
        v = v + more * np.isin(facts["part"], ids)
    lab, extra = facts["label"], gloss(facts, style["lamp"])
    out = np.zeros(lab.shape, np.uint8)
    for name, mat in style["materials"].items():
        here = lab == INDEX[name]
        if not here.any():
            continue
        ramp = np.array(mat["ramp"], np.uint8)
        steps = np.array(mat.get("steps", style["steps"][str(len(ramp))]), float) if len(ramp) > 1 else np.array([])
        level = v[here] + mat.get("bias", 0.0) + mat.get("gloss", 0.0) * extra[here]
        level += mat.get("grain", 0.0) * facts["grain"][here].astype(float) / 127  # mottled skin, worn cloth
        out[here] = ramp[np.digitize(level, steps)]
    return out


def solid_mask(facts, style):
    m = facts["cover"] >= style.get("cover", 0.44) * 255
    lone = m & (sum(shift(m, *d, fill=False).astype(int) for d in RING) <= 1)
    return m & ~lone


def inner_lines(facts, slots, mask, style):
    """Where one part stands clear in front of another, the one behind gets a dark edge."""
    part, depth = facts["part"].astype(int), facts["depth"].astype(float)
    lab = facts["label"]
    keep = np.isin(lab, [INDEX[n] for n in style["neverLine"]])
    out = slots.copy()
    deep, soft = np.zeros(mask.shape, bool), np.zeros(mask.shape, bool)
    for d in CROSS:
        p, z, m = shift(part, *d), shift(depth, *d), shift(mask, *d, fill=False)
        gap = np.where(m & mask & (p != part), depth - z, 0)
        deep |= gap > style["lineDeep"]
        soft |= gap > style["lineSoft"]
    out[deep & ~keep & mask] = INK
    line = np.zeros(256, np.uint8)
    for name, mat in style["materials"].items():
        line[INDEX[name]] = mat.get("line", mat["ramp"][0])
    here = soft & ~deep & ~keep & mask
    out[here] = line[lab[here]]
    return out


def tidy(slots, facts, mask, style, rounds=2):
    """Lone tone pixels inside one material join their neighbours, so clusters read as drawn."""
    lab = facts["label"]
    loud = np.isin(lab, [INDEX[n] for n in style["neverTidy"]])
    out = slots.copy()
    for _ in range(rounds):
        near = np.stack([np.where(shift(lab, *d) == lab, shift(out, *d), 255) for d in RING])
        same = (near == out[None]).sum(0)
        side = (near[:4] == out[None]).sum(0)
        best, votes = out.copy(), np.zeros(out.shape, int)
        for s in np.unique(out[mask]):
            c = (near == s).sum(0)
            best, votes = np.where(c > votes, s, best), np.maximum(c, votes)
        lone = mask & ~loud & (out != INK) & (side == 0) & (same <= 1) & (votes >= 3)
        out[lone] = best[lone]
    return out


def outline(slots, mask):
    """One dark pixel all round, outside the body. A body that already ends in a dark pixel needs no second one."""
    edge = np.zeros(mask.shape, bool)
    for d in CROSS:
        edge |= shift(mask & (slots != INK), *d, fill=False)
    out = np.where(mask, slots, CLEAR).astype(np.uint8)
    out[edge & ~mask] = INK
    return out


def soften(slots, facts, style):
    """Where the dark line turns a corner, the pixel in its bend gets a darker tone, so curves do not look like stairs."""
    ink = slots == INK
    up, down, left, right = (shift(ink, *d, fill=False) for d in CROSS)
    bend = (up ^ down) & (left ^ right) & (slots > INK)
    out, darker = slots.copy(), np.arange(256, dtype=np.uint8)
    for name, mat in style["materials"].items():
        ramp = [s for s in mat["ramp"] if s != INK]
        darker[:] = np.arange(256)
        for a, b in zip(ramp[1:], ramp):
            darker[a] = b
        here = bend & (facts["label"] == INDEX[name])
        out[here] = darker[slots[here]]
    return out


def finish(facts, style, parts=()):
    """Facts of one picture to a finished slot picture."""
    mask = solid_mask(facts, style)
    slots = paint(facts, style, parts)
    slots = tidy(slots, facts, mask, style)
    slots = inner_lines(facts, slots, mask, style)
    return soften(outline(slots, mask), facts, style)
