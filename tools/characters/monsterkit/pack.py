"""Packs finished frames: trimmed, one sheet per drawn size, and a description the game can read.

Pixels are stored as slot numbers in a 16-colour picture whose palette is the home kit, so the file
looks right in any viewer and the away kit is a colour swap. Every frame carries its foot point.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

from . import moves, preview, scene, view

FACINGS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]  # eighths of a turn, clockwise from up the screen
FRAME = ["x", "y", "width", "height", "footX", "footY", "ballX", "ballY", "ballInFront"]  # numbers per frame
LEVELS = {0, 36, 73, 109, 146, 182, 219, 255}
PUBLIC = preview.ROOT.parent.parent / "public" / "assets" / "characters"


def check_colours(colours, stored=True):
    """At most 15, all on the console's 9-bit grid. The kit stored in the file needs 15 different ones."""
    if len(colours) > 15:
        raise ValueError(f"{len(colours)} colours, 15 fit")
    if stored and len({c.upper() for c in colours}) != len(colours):
        raise ValueError("two slots share a colour, the game could not tell them apart")
    for c in colours:
        if not {int(c[i:i + 2], 16) for i in (0, 2, 4)} <= LEVELS:
            raise ValueError(f"{c} is not on the 9-bit colour grid")


def trim(slots, foot):
    """Cut away the clear border. Returns the box and the foot point inside it."""
    ys, xs = np.nonzero(slots)
    if len(ys) == 0:
        raise ValueError("a frame without a single pixel")
    y, x = ys.min(), xs.min()
    return slots[y:ys.max() + 1, x:xs.max() + 1], (int(foot[0] - x), int(foot[1] - y))


def shelves(sizes, width):
    """Places for boxes ``(height, width)``, tallest first, one clear pixel between them."""
    places, x, y, tall, right = [(0, 0)] * len(sizes), 0, 0, 0, 0
    for i in sorted(range(len(sizes)), key=lambda i: (-sizes[i][0], -sizes[i][1], i)):
        h, w = sizes[i]
        if x + w > width:
            x, y, tall = 0, y + tall + 1, 0
        places[i] = (x, y)
        x, tall, right = x + w + 1, max(tall, h), max(right, x + w)
    return places, (right, y + tall)


def write_sheet(path, frames, colours, width=1024):
    """Save trimmed frames ``(box, foot)``; returns ``[x, y, width, height, footX, footY]`` for each."""
    check_colours(colours)
    first, unique, which = {}, [], []
    for box, _ in frames:
        key = (box.shape, box.tobytes())
        if key not in first:
            first[key] = len(unique)
            unique.append(box)
        which.append(first[key])
    places, (w, h) = shelves([b.shape for b in unique], width)
    sheet = np.zeros((h, w), np.uint8)
    for box, (x, y) in zip(unique, places):
        sheet[y:y + box.shape[0], x:x + box.shape[1]] = box
    image = Image.fromarray(sheet, "P")
    image.putpalette([0, 0, 0] + [int(c[i:i + 2], 16) for c in colours for i in (0, 2, 4)])
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    image.save(path, transparency=0, bits=4, optimize=True)
    return [[*places[k], box.shape[1], box.shape[0], *foot] for k, (box, foot) in zip(which, frames)]


def grip(st, cid, move, f, facing, size):
    """Where a held ball sits, from the foot point, and whether it covers the body (1) or hides behind it (0)."""
    x, y, front = scene.hand_at(cid, move, f, facing, size, (0, 0), st=st)
    return [round(float(x)), round(float(y)), int(front)]


def pack(cid, out=PUBLIC, names=None, sizes=None):
    st = preview.settings(cid)
    palette = st["palette"]
    slots = palette["slots"]
    sizes = sizes or view.SIZES
    names = names or moves.names(st)
    note = {
        "format": 1, "id": st["id"], "name": st["name"], "team": st["team"], "role": st["role"], "number": st.get("number"),
        "tall": st["height"],
        "colours": {"slots": slots, "kit": [i + 1 for i, n in enumerate(slots) if n.startswith(("kit", "trim"))],
                    "home": palette["home"], "away": palette["away"]},
        "facings": FACINGS, "frame": FRAME, "moves": {}, "sizes": {},
    }
    check_colours(palette["home"])
    check_colours(palette["away"], stored=False)
    for size in sizes:
        flat, keys, held = [], [], []
        for move in names:
            a, meta = preview.finished(cid, move, size, st, FACINGS)
            foot = view.cell(st, size)["anchor"]
            note["moves"][move] = {"loop": meta["loop"], "ms": [s["ms"] for s in moves.clip(move, st)],
                                   "events": {str(i): e for i, e in enumerate(meta["events"]) if e}}
            for d, facing in enumerate(FACINGS):
                for f in range(len(a)):
                    flat.append(trim(a[f, d], foot))
                    keys.append(move)
                    held.append(grip(st, cid, move, f, facing, size))
        name = f"{cid}-{round(size * 100)}.png"
        places = write_sheet(Path(out) / name, flat, palette["home"])
        frames = {move: [] for move in names}  # facing by facing, frame by frame, all in one row of numbers
        for move, place, ball in zip(keys, places, held):
            frames[move] += [int(v) for v in place + ball]
        note["sizes"][f"{size:g}"] = {"sheet": name, "frames": frames}
        print(f"{name}: {len(flat)} frames, {(Path(out) / name).stat().st_size // 1024} KB, {Image.open(Path(out) / name).size}")
    path = Path(out) / f"{cid}.json"
    path.write_text(to_json(note))
    print(path.name, path.stat().st_size // 1024, "KB")
    return note


def to_json(value, wide=100):
    """JSON laid out the way the project's formatter does it, so the file needs no exception."""

    def write(v, pad, used):
        if isinstance(v, dict) and v:
            rows = []
            for k, x in v.items():
                key = json.dumps(k) + ": "
                rows.append(" " * (pad + 2) + key + write(x, pad + 2, pad + 2 + len(key)))
            return "{\n" + ",\n".join(rows) + "\n" + " " * pad + "}"
        if not isinstance(v, list) or not v:
            return json.dumps(v)
        words = [write(x, pad + 2, pad + 2) for x in v]
        flat = "[" + ", ".join(words) + "]"
        if used + len(flat) < wide and "\n" not in flat:
            return flat
        words = [w + "," for w in words[:-1]] + words[-1:]
        lines = [words[0]]
        for w in words[1:]:
            if isinstance(v[0], (int, float)) and pad + 3 + len(lines[-1]) + len(w) <= wide:
                lines[-1] += " " + w
            else:
                lines.append(w)
        return "[\n" + "\n".join(" " * (pad + 2) + x for x in lines) + "\n" + " " * pad + "]"

    return write(value, 0, 0) + "\n"
