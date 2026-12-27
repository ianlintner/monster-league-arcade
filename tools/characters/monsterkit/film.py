"""Moving pictures for review: turntables, run cycles, strips. Always whole-number enlargement."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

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


def panel(slots, pal, anchor, box, pad=4, ground=preview.GRASS):
    """One frame with its shadow on plain grass, cropped to ``box`` in cell pixels."""
    h, w = slots.shape
    pic, dark = np.full((h, w, 3), ground, np.uint8), np.zeros((h, w), bool)
    scene.shadow(dark, slots, anchor, (anchor[0], anchor[1] - 1))
    scene.shade(pic, dark)
    scene.put(pic, slots, pal, anchor, anchor)
    x0, y0, x1, y1 = box
    return pic[max(y0 - pad, 0): y1 + pad, max(x0 - pad, 0): x1 + pad]


def turntable(cid, path, scale=5, size=1.0):
    st = preview.settings(cid)
    a, meta = preview.finished(cid, "stance", size, st)
    box, pal, anchor = preview.crop_box(a[:1]), preview.colours(st), view.cell(st, size)["anchor"]
    frames = [panel(a[0, meta["dirs"].index(d)], pal, anchor, box) for d in ROUND]
    save_gif(frames, 160, path, scale)


def cycle(cid, move, path, dirs=("N", "NE", "E", "SE", "S"), scale=4, size=1.0, ms=None):
    """One move from several sides, side by side, at its own speed."""
    st = preview.settings(cid)
    a, meta = preview.finished(cid, move, size, st, list(dirs))
    box, pal, anchor = preview.crop_box(a), preview.colours(st), view.cell(st, size)["anchor"]
    frames = [np.concatenate([panel(a[f, d], pal, anchor, box) for d in range(len(dirs))], 1) for f in range(len(a))]
    save_gif(frames, ms or meta["ms"], path, scale)


def silhouettes(cids, path, scale=5, facings=("N", "NE", "E", "SE", "S"), move="stance"):
    """Plain black shapes: the test that no two monsters can be mistaken for each other."""
    rows = []
    for cid in cids:
        a, _ = preview.finished(cid, move, 1.0, None, list(facings))
        x0, y0, x1, y1 = preview.crop_box(a[:1])
        rows.append(np.concatenate([np.pad(a[0, d, y0:y1, x0:x1] > 0, 4) for d in range(len(facings))], 1))
    wide = max(r.shape[1] for r in rows)
    pic = np.concatenate([np.pad(r, ((0, 0), (0, wide - r.shape[1]))) for r in rows])
    rgb = np.where(pic[..., None], (10, 8, 14), (214, 206, 190)).astype(np.uint8)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    scene.enlarge(rgb, scale).save(path)
    print("wrote", path)


def compare(ground, box, routes, spots, scale, path_png, path_gif, ms=70):
    """Two ways of drawing the same frames, side by side on one crop of the field.

    ``routes`` maps a title to ``frames(heading, f)``; ``spots`` lists ``(heading, x, y)`` on the field.
    """
    x0, y0, x1, y1 = box
    films = []
    for f in range(8):
        halves = []
        for title, (frame, pal, anchor) in routes.items():
            pic, dark = ground.copy(), np.zeros(ground.shape[:2], bool)
            for heading, x, y in spots:
                scene.shadow(dark, frame(heading, f), anchor, (x, y - 1))
            scene.shade(pic, dark)
            for heading, x, y in sorted(spots, key=lambda s: s[2]):
                scene.put(pic, frame(heading, f), pal, anchor, (x, y))
            halves.append(captioned(pic[y0:y1, x0:x1], title, scale))
        gap = np.full((halves[0].shape[0], 2, 3), 255, np.uint8)
        films.append(np.concatenate([halves[0], gap, halves[1]], 1))
    scene.enlarge(films[1], scale).save(path_png)
    save_gif(films, ms, path_gif, scale)


def captioned(pic, title, scale):
    """The picture with its name on a strip below, in plain small letters."""
    strip = Image.new("RGB", (pic.shape[1], 11 if scale > 1 else 13), (20, 16, 26))
    ImageDraw.Draw(strip).text((3, -1 if scale > 1 else 0), title, fill=(236, 226, 200), font=ImageFont.load_default(10))
    return np.concatenate([pic, np.array(strip)])
