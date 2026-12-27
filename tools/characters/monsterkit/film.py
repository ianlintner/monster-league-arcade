"""Moving pictures for review: turntables, run cycles, strips. Always whole-number enlargement."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

from . import preview, scene, view

ROUND = ["S", "SE", "E", "NE", "N", "NW", "W", "SW"]


def save_gif(frames, ms, path, scale=4):
    """Write whole frames with one shared palette, so colours do not shimmer in the file."""
    pics = [Image.fromarray(np.repeat(np.repeat(f, scale, 0), scale, 1)) for f in frames]
    both = Image.new("RGB", (pics[0].width, pics[0].height * min(len(pics), 4)))
    for i, p in enumerate(pics[:: max(len(pics) // 4, 1)][:4]):
        both.paste(p, (0, i * p.height))
    pal = both.quantize(255, dither=Image.Dither.NONE)
    out = [p.quantize(palette=pal, dither=Image.Dither.NONE) for p in pics]
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    out[0].save(path, save_all=True, append_images=out[1:], duration=ms, loop=0, disposal=1, optimize=False)
    print("wrote", path, pics[0].size, len(pics), "frames")


def panel(cid, slots, pal, anchor, size=1.0, pad=4, ground=preview.GRASS, box=None):
    """One frame with its shadow on plain grass, cropped to ``box`` in cell pixels."""
    h, w = slots.shape
    pic = np.full((h, w, 3), ground, np.uint8)
    wide = {"zombie-lineman": 22}.get(cid, 16) * size
    scene.shadow(pic, anchor[0], anchor[1] - 1, wide, wide * 0.3, (34, 40, 24))
    scene.put(pic, slots, pal, anchor, anchor)
    x0, y0, x1, y1 = box
    return pic[max(y0 - pad, 0): y1 + pad, max(x0 - pad, 0): x1 + pad]


def turntable(cid, path, scale=5):
    st = preview.settings(cid)
    a, meta = preview.finished(cid, "stance", 1.0, st)
    box, pal, anchor = preview.crop_box(a[:1]), preview.colours(st), view.cell(st, 1.0)["anchor"]
    frames = [panel(cid, a[0, meta["dirs"].index(d)], pal, anchor, box=box) for d in ROUND]
    save_gif(frames, 160, path, scale)


def cycle(cid, move, path, dirs=("N", "NE", "E", "SE", "S"), scale=4, ms=71, size=1.0):
    st = preview.settings(cid)
    a, meta = preview.finished(cid, move, size, st, list(dirs))
    box, pal, anchor = preview.crop_box(a), preview.colours(st), view.cell(st, size)["anchor"]
    frames = [np.concatenate([panel(cid, a[f, d], pal, anchor, size, box=box) for d in range(len(dirs))], 1) for f in range(len(a))]
    save_gif(frames, ms or meta["ms"], path, scale)
