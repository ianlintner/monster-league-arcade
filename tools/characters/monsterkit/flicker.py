"""How much a hard part of the body changes its drawing from one frame to the next.

A helmet does not change shape while its owner runs. So a patch of helmet pixels is taken from one
frame and looked for in the next one, a few pixels around. The share of pixels with another colour
at the best place is what the eye sees as boiling. Turning of the head costs both routes the same.
"""

from __future__ import annotations

import numpy as np

HARD = {"helmet": ["helmet"], "right pad": ["padR", "skirtR"], "left pad": ["padL", "skirtL"]}


def changed(now, after, mask, reach=6):
    """Smallest share of masked pixels whose slot differs, over all shifts up to ``reach``."""
    ys, xs = np.nonzero(mask)
    if len(ys) == 0:
        return np.nan
    pad = np.pad(after, reach)
    mine = now[ys, xs]
    best = 1.0
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            best = min(best, float((pad[ys + dy + reach, xs + dx + reach] != mine).mean()))
    return best


def part_mask(facts, parts, frame, direction, names):
    ids = [parts.index(n) for n in names if n in parts]
    return np.isin(facts["part"][frame, direction], ids) & (facts["cover"][frame, direction] > 127)


def measure(frames, facts, parts, direction, loop=True):
    """Mean change per hard part over a move. ``frames`` is (frame, height, width) of slots."""
    out = {}
    count = len(frames)
    for name, names in HARD.items():
        got = []
        for f in range(count if loop else count - 1):
            mask = part_mask(facts, parts, f, direction, names) & (frames[f] > 0)
            if mask.sum() >= 12:
                got.append(changed(frames[f], frames[(f + 1) % count], mask))
        out[name] = float(np.mean(got)) if got else np.nan
    return out


def sway(frames):
    """How much body height and area jump between frames, as a share of their mean."""
    tall = np.array([(f > 0).any(1).sum() for f in frames], float)
    area = np.array([(f > 0).sum() for f in frames], float)
    jump = lambda v: float(np.abs(np.diff(np.append(v, v[0]))).mean() / v.mean())
    return {"height": jump(tall), "area": jump(area)}
