#!/usr/bin/env python3
"""Turn painted source pictures into the stage's props.

  python3 tools/stage/pack_props.py SOURCES_FOLDER

Every object is reduced from the painting to each of the eight sizes on its own; nothing is scaled
twice. A game pixel takes the colour that covers most of it, so clusters stay crisp. Colours sit on
the console's 9-bit grid, at most 15 per object. Writes public/assets/stage/props.png and .json.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / "public/assets/stage"
LEVELS = np.array([0, 36, 73, 109, 146, 182, 219, 255])
SIZE_STEPS = (1, 0.88, 0.76, 0.64, 0.55, 0.47, 0.4, 0.34)
MAX_COLOURS = 15
# A game pixel is drawn when so much of it is covered. Far away twigs would vanish with a half.
COVERED = {"tree": (0.5, 0.34), "crooked-tree": (0.5, 0.34), "firebowl": (0.5, 0.42)}
ATLAS_WIDTH = 512
GAP = 1

# Sheet, columns, rows, then for each cell a name and its height in game pixels at full size.
# None: painted, but not used; the game draws its fence and its graves by code.
SHEETS = [
    ("props-0.png", 4, 3, [
        ("tombstone", 31), ("cross", 37), ("stump", 22), None,
        ("pumpkin", 21), ("lantern", 27), ("gargoyle", 66), ("firebowl", 60),
        ("tree", 84), ("crooked-tree", 66), None, ("floodlight", 118)]),
    ("crowd-0.png", 6, 4, [(f"fan{i // 2}-{'cheer' if i % 2 else 'calm'}", 33) for i in range(24)]),
    ("crypt-0.png", 1, 1, [("crypt", 92)]),
    ("castle-0.png", 4, 2, [
        ("statue", 58), ("brazier-0", 66), ("brazier-1", 66), ("arch", 70),
        ("banner", 58), ("torch", 40), ("pillar", 72), ("goal", 24)]),
]


def on_grid(rgb):
    """Nearest 9-bit colour, as levels 0 to 7."""
    return np.abs(rgb[..., None].astype(int) - LEVELS).argmin(-1)


def limit_colours(levels, solid):
    """Keep the 15 colours that matter most; give every other pixel the nearest of them."""
    keys = levels[..., 0] * 64 + levels[..., 1] * 8 + levels[..., 2]
    found, counts = np.unique(keys[solid], return_counts=True)
    table = np.stack([found // 64, found // 8 % 8, found % 8], 1)
    # Small bright spots (eyes, flames) count more than their size.
    spread = table.max(1) - table.min(1)
    keep = np.argsort(-(counts * (1 + spread * 0.35)))[:MAX_COLOURS]
    palette = table[keep]
    distance = ((levels[..., None, :] - palette) ** 2 * np.array([3, 5, 2])).sum(-1)
    return distance.argmin(-1), palette


def reduce(index, solid, palette, height, covered=0.5):
    """Majority vote per game pixel. The darkest colour wins close calls, so outlines stay closed."""
    h, w = index.shape
    width = max(1, round(w * height / h))
    ys = np.minimum((np.arange(h) * height / h).astype(int), height - 1)
    xs = np.minimum((np.arange(w) * width / w).astype(int), width - 1)
    votes = np.zeros((height, width, len(palette)))
    yy, xx = np.meshgrid(ys, xs, indexing="ij")
    np.add.at(votes, (yy[solid], xx[solid], index[solid]), 1)
    area = np.zeros((height, width))
    np.add.at(area, (yy, xx), 1)
    votes[..., palette.sum(1).argmin()] *= 1.25
    rgb = LEVELS[palette[votes.argmax(-1)]].astype(np.uint8)
    alpha = np.where(votes.sum(-1) > area * covered, 255, 0).astype(np.uint8)
    return np.dstack([rgb, alpha])


def cells(sheet, columns, rows):
    """The object in each cell, cut to its own outline."""
    image = np.asarray(sheet.convert("RGBA"))
    h, w = image.shape[:2]
    for i in range(columns * rows):
        c, r = i % columns, i // columns
        cell = image[r * h // rows:(r + 1) * h // rows, c * w // columns:(c + 1) * w // columns]
        solid = cell[..., 3] > 127
        ys, xs = np.where(solid)
        yield cell[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def main():
    sources = Path(sys.argv[1])
    drawn = {}
    for file, columns, rows, names in SHEETS:
        for prop, cell in zip(names, cells(Image.open(sources / file), columns, rows)):
            if prop is None:
                continue
            name, height = prop
            solid = cell[..., 3] > 127
            index, palette = limit_colours(on_grid(cell[..., :3]), solid)
            near, far = COVERED.get(name, (0.5, 0.5))
            drawn[name] = [
                reduce(index, solid, palette, max(1, round(height * step)), near if step > 0.6 else far)
                for step in SIZE_STEPS
            ]
    # Tallest first, in rows: small and simple.
    sizes = range(len(SIZE_STEPS))
    order = sorted(((n, s) for n in drawn for s in sizes), key=lambda k: -drawn[k[0]][k[1]].shape[0])
    x = y = line = 0
    places = {name: [None] * len(SIZE_STEPS) for name in drawn}
    for name, size in order:
        h, w = drawn[name][size].shape[:2]
        if x + w > ATLAS_WIDTH:
            x, y, line = 0, y + line + GAP, 0
        places[name][size] = [x, y, w, h]
        x, line = x + w + GAP, max(line, h)
    atlas = np.zeros((y + line, ATLAS_WIDTH, 4), np.uint8)
    for name, boxes in places.items():
        for (x, y, w, h), pixels in zip(boxes, drawn[name]):
            atlas[y:y + h, x:x + w] = pixels
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(atlas).save(OUT / "props.png", optimize=True)
    # one box to a line, as the format check of the repository wants it
    lists = {name: ",\n".join(f"    {json.dumps(box)}" for box in boxes) for name, boxes in places.items()}
    rows = ",\n".join(f'  "{name}": [\n{boxes}\n  ]' for name, boxes in sorted(lists.items()))
    (OUT / "props.json").write_text("{\n" + rows + "\n}\n")
    print(f"{len(drawn)} props, atlas {atlas.shape[1]}x{atlas.shape[0]}, "
          f"{(OUT / 'props.png').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
