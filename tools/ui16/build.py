#!/usr/bin/env python3
"""Build the painted pictures of the interface kit from their source paintings.

  python tools/ui16/build.py <folder with the source paintings> [name ...]

Needs numpy and Pillow. Letters, frames and badges are drawn in code (packages/shared-core/src/ui16);
only pictures that are painted by hand or by an image model come through here. Every output is an
indexed PNG at the size it is shown, on the console's 9-bit colour grid.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from reduce import LEVELS, clean, outline, paint, pick_palette, reduce

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/assets/ui16"
LAB = ROOT / "apps/arcade-hub/lab"
PLUM = (36, 0, 36)
MOON = ((146, 109, 219), (182, 146, 219), (219, 182, 255))


def load(src, name, box=None):
    im = Image.open(src / f"{name}.png").convert("RGBA")
    if box:
        w, h = im.size
        im = im.crop((round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h)))
    return im


def trim(im):
    solid = im.getchannel("A").point(lambda v: 255 if v > 60 else 0)
    return im.crop(solid.getbbox())


def pixels(im, step=5):
    a = np.asarray(im)
    return a[a[..., 3] > 200][::step, :3]


def cutout(im, size, colours, force=(PLUM,), keep_bright=True, dark=0.42, line=True, sharpen=0.6):
    """A figure on a clear ground: few colours, clean pixels, a one-pixel outline."""
    pal = pick_palette(pixels(im), colours, force=force)
    idx = reduce(im, size, pal, dark=dark, sharpen=sharpen)
    keep = [i for i, c in enumerate(pal) if keep_bright and max(c) == 255 and min(c) < 120]
    idx = clean(idx, keep=keep)
    if line:
        idx = outline(idx, 0)
    return paint(idx, pal)


def picture(im, size, colours, sharpen=0.5, force=()):
    """A full rectangle without clear pixels. `force` keeps colours of small but important things."""
    im = im.convert("RGB").convert("RGBA")
    pal = pick_palette(pixels(im, 11), colours, force=(PLUM, *force), accent=2.0)
    return paint(clean(reduce(im, size, pal, dark=0.6, sharpen=sharpen)), pal)


def night_grass(im, foot):
    """Take the strong green out of the lower part of a picture, below the row `foot` (0 to 1)."""
    a = np.asarray(im.convert("RGB")).astype(np.float64)
    top = round(im.height * foot)
    low = a[top:]
    grey = low.mean(-1, keepdims=True)
    green = (low[..., 1:2] > low[..., 0:1] + 8) & (low[..., 1:2] >= low[..., 2:3])
    a[top:] = np.where(green, (low * 0.55 + grey * 0.45) * [1.18, 1.12, 0.85], low)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def cooler_violet(im):
    """The painter's violet is close to magenta; bring it to the violet of the target pictures."""
    a = np.asarray(im.convert("RGBA")).astype(np.float64)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    part = np.clip((np.minimum(r * 1.05, b) - g - 15) / 40, 0, 1) * (b > 40)
    a[..., 0] = r * (1 - 0.08 * part)
    a[..., 1] = g + (r + g + b) / 3 * 0.28 * part
    a[..., 2] = b * (1 + 0.03 * part)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8), "RGBA")


def fit(im, w, h):
    k = min(w / im.width, h / im.height)
    return max(1, round(im.width * k)), max(1, round(im.height * k))


def save(im, name, folder=OUT):
    """Indexed PNG; index 0 is clear when the picture has clear pixels."""
    a = np.asarray(im.convert("RGBA"))
    solid = a[..., 3] > 0
    colours, inv = np.unique(a[solid][:, :3], axis=0, return_inverse=True)
    clear = not solid.all()
    idx = np.zeros(solid.shape, dtype=np.uint8)
    idx[solid] = inv.ravel() + (1 if clear else 0)
    out = Image.fromarray(idx, "P")
    pal = ([[255, 0, 255]] if clear else []) + colours.tolist()
    out.putpalette([v for c in pal for v in c])
    folder.mkdir(parents=True, exist_ok=True)
    args = {"transparency": 0} if clear else {}
    out.save(folder / f"{name}.png", optimize=True, bits=8 if len(pal) > 16 else 4, **args)
    return {"file": f"{name}.png", "w": out.width, "h": out.height, "colours": len(colours)}


CAPTAINS = {
    "reapers": ("captain_reapers_c-0", 1.0),
    "stiffs": ("captain_stiffs-0", 1.0),
    "nightstalkers": ("captain_nightstalkers-0", 1.0),
    "ghouls": ("captain_ghouls_b-0", 1.0),
}
TEAMS = ["reapers", "stiffs", "nightstalkers", "ghouls"]


def captain(src, team):
    name, part = CAPTAINS[team]
    im = trim(load(src, name))
    im = im.crop((0, 0, im.width, round(im.height * part)))
    if team == "reapers":
        im = cooler_violet(im)
    return save(cutout(im, (round(im.width * 150 / im.height), 150), 15), f"captain-{team}")


def crests(src, size):
    sheet = Image.new("RGBA", (size * 4, size))
    for i in range(4):
        q = (i % 2) / 2, (i // 2) / 2
        im = trim(load(src, "crests-0", (q[0], q[1], q[0] + 0.5, q[1] + 0.5)))
        w, h = fit(im, size - 2, size - 2)
        cell = cutout(im, (w, h), 15 if size > 20 else 10, dark=0.42 if size > 40 else 0.5)
        sheet.alpha_composite(cell, (i * size + (size - w) // 2, size - 1 - h))
    return save(sheet, f"crests-{size}")


ARENAS = ["cursed-graveyard", "brimstone-hellfire-pit", "ectoplasm-swamp"]


def arena(src, i):
    """The painting of one arena; all three hang side by side in one picture."""
    return load(src, "arenas-0", (i / 3 + 0.008, 0.012, (i + 1) / 3 - 0.008, 0.988))


def arenas(src):
    made = {}
    for i, n in enumerate(ARENAS):
        im = arena(src, i)
        w, h = 144, 88
        k = im.width / w
        top = round((im.height - h * k) * 0.42)
        made[f"arena-{n}"] = save(picture(im.crop((0, top, im.width, top + round(h * k))), (w, h), 24), f"arena-{n}")
    return made


def fields(src):
    """The other two arenas behind the interface in the workshop, at the sizes of its first field."""
    shapes = {"near": (512, 288, 0.123), "wide": (704, 320, 0.152), "tall": (320, 704, 0.0)}
    for i, n in enumerate(ARENAS[1:], 1):  # the first is painted by itself, with two teams on it
        im = arena(src, i)
        for shape, (w, h, top) in shapes.items():
            k = max(w / im.width, h / im.height)
            x, y = round((im.width - w / k) / 2), round(im.height * top)
            part = im.crop((x, y, x + round(w / k), y + round(h / k)))
            save(picture(part, (w, h), 24), f"field-{n}-{shape}", LAB)
    return {}


def tricks(src):
    sheet = Image.new("RGBA", (40 * 9, 40))
    for i in range(9):
        x, y = (i % 3) / 3, (i // 3) / 3
        im = trim(load(src, "tricks-0", (x, y, x + 1 / 3, y + 1 / 3)))
        w, h = fit(im, 38, 38)
        sheet.alpha_composite(cutout(im, (w, h), 12), (i * 40 + (40 - w) // 2, (40 - h) // 2))
    return save(sheet, "tricks")


def signs(src):
    """Emblems of the banners: touchdown, goal, fumble, casualty, penalty, first down."""
    sheet = Image.new("RGBA", (56 * 6, 56))
    again = {1: 0, 2: 1, 5: 2}  # painted a second time, simpler and brighter
    for i in range(6):
        x, y = (i % 3) / 3, (i // 3) / 2
        part = ("signs-0", (x, y, x + 1 / 3, y + 1 / 2))
        if i in again:
            part = ("signs_b-0", (again[i] / 3, 0, (again[i] + 1) / 3, 1))
        im = trim(load(src, *part))
        w, h = fit(im, 56, 56)
        sheet.alpha_composite(cutout(im, (w, h), 14), (i * 56 + (56 - w) // 2, (56 - h) // 2))
    return save(sheet, "signs")


# Eyes are only a few pixels large and would get lost: their colour in the picture, which source
# pixels belong to them, and where the face is (parts of width and height).
EYES = {
    "reaper": ((73, 255, 255), lambda r, g, b: (b > 150) & (g > 130) & (r < g - 50), (0.4, 0.28, 0.7, 0.42)),
    "vampire": ((255, 36, 36), lambda r, g, b: (r > 170) & (g < 110) & (b < 110), (0.32, 0.13, 0.41, 0.21)),
}


def title_part(src, name, size, out=None):
    """The logo or one of the two players of the title screen, as large as fits in `size`."""
    im = trim(load(src, f"title_{name}-0"))
    if name == "reaper":
        im = cooler_violet(im)
    w, h = fit(im, *size)
    made = cutout(im, (w, h), 14 if name in EYES else 15)
    if name in EYES:
        colour, eye, (x0, y0, x1, y1) = EYES[name]
        a = np.asarray(im).astype(int)
        mask = Image.fromarray((eye(a[..., 0], a[..., 1], a[..., 2]) & (a[..., 3] > 200)).astype(np.uint8) * 255)
        lit = np.asarray(mask.resize((w, h), Image.BOX)) > 80
        face = np.zeros_like(lit)
        face[round(y0 * h):round(y1 * h), round(x0 * w):round(x1 * w)] = True
        out = np.asarray(made).copy()
        out[lit & face] = (*colour, 255)
        made = Image.fromarray(out)
    return save(made, f"title-{out or name}")


def ragged(idx, seed):
    """Break the flat lower edge of a drift into thin streaks that thin out downwards."""
    h, w = idx.shape
    rng = np.random.default_rng(seed + 5)
    out = idx.copy()
    for back in range(12):
        y = h - 1 - back
        x = 0
        while x < w:
            run = int(rng.integers(6, 26))
            if rng.random() > 0.12 + back * 0.075:
                out[y, x:x + run] = -1
            x += run
    return out


def fog(src):
    """Three drifts of ground fog, one below the other in rows of 40."""
    im = load(src, "fog-0")
    rows = np.asarray(im.getchannel("A")).max(1) > 60
    edges = np.flatnonzero(np.diff(np.concatenate([[False], rows, [False]]).astype(int)))
    bands = [(a, b) for a, b in edges.reshape(-1, 2) if b - a > im.height * 0.08][:3]
    sheet = Image.new("RGBA", (280, 40 * len(bands)))
    pal = pick_palette(pixels(im), 5)
    dim = np.maximum(pal - 36, 0)  # one level darker, so it stays behind the letters
    dim = LEVELS[np.abs(dim[..., None] - LEVELS).argmin(-1)]
    for i, (a, b) in enumerate(bands):
        part = trim(im.crop((0, int(a), im.width, int(b))))
        w, h = fit(part, 280, 40)
        idx = clean(reduce(part, (w, h), pal, dark=1.1, sharpen=0.4))
        idx = ragged(idx, seed=i)
        sheet.alpha_composite(paint(idx, dim), ((280 - w) // 2, i * 40 + 40 - h))
    return save(sheet, "fog")


def main():
    src = Path(sys.argv[1])
    want = set(sys.argv[2:])
    jobs = {f"captain-{t}": lambda t=t: captain(src, t) for t in TEAMS}
    jobs |= {f"crests-{s}": lambda s=s: crests(src, s) for s in (64, 32, 16)}
    jobs["vs"] = lambda: save(cutout(trim(load(src, "vs-0")), fit(trim(load(src, "vs-0")), 200, 66), 12), "vs")
    jobs["backdrop"] = lambda: save(picture(night_grass(load(src, "backdrop_b-0", (0, 0, 1, 344 / 360)), 0.364), (640, 344), 31, force=MOON), "backdrop")
    jobs["floodlight"] = lambda: save(cutout(trim(load(src, "floodlight-0")), fit(trim(load(src, "floodlight-0")), 200, 92), 12), "floodlight")
    jobs["crowd"] = lambda: save(cutout(trim(load(src, "crowd-0")), fit(trim(load(src, "crowd-0")), 999, 64), 15), "crowd")
    jobs["arenas"] = lambda: arenas(src)
    jobs["fields"] = lambda: fields(src)
    jobs["tricks"] = lambda: tricks(src)
    jobs["signs"] = lambda: signs(src)
    jobs["fog"] = lambda: fog(src)
    for name, size in (("logo", (240, 200)), ("reaper", (300, 250)), ("vampire", (300, 150)), ("ice", (260, 90))):
        jobs[f"title-{name}"] = lambda n=name, s=size: title_part(src, n, s)
    # windows of less than 500 pixels at zoom 2 are narrower than the large logo
    jobs["title-logo-small"] = lambda: title_part(src, "logo", (184, 200), "logo-small")
    jobs["title-back"] = lambda: save(picture(night_grass(load(src, "title_back-0"), 0.62), (512, 288), 31, force=MOON), "title-back")
    index = OUT / "ui16.json"
    data = json.loads(index.read_text()) if index.exists() else {}
    for name, job in jobs.items():
        if want and name not in want:
            continue
        made = job()
        data.update(made if name in ("arenas", "fields") else {name: made})
        print(name, made, flush=True)
    # two spaces, as the repository's formatter writes it
    index.write_text(json.dumps(dict(sorted(data.items())), indent=2) + "\n")


if __name__ == "__main__":
    main()
