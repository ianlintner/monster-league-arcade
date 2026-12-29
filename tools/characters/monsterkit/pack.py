"""Packs finished frames: trimmed, one sheet per drawn size, and a description the game can read.

Pixels are stored as slot numbers in a 16-colour picture whose palette is the home kit, so the file
looks right in any viewer and the away kit is a colour swap. Every frame carries its foot point.
Sheets that exist are only replaced once all the new ones are done.
"""

from __future__ import annotations

import json
import struct
import tempfile
import zlib
from pathlib import Path

import numpy as np

from . import facts, moves, moves_block, preview, scene, view

FACINGS = view.ROUND
FRAME = ["x", "y", "width", "height", "footX", "footY", "ballX", "ballY", "ballInFront"]  # numbers per frame
ASLANT = {"NE": "E", "SE": "E", "SW": "W", "NW": "W"}  # who goes down at an angle is seen from his side
TO_US = {"N": "S", "NE": "SE", "E": "SE", "W": "SW", "NW": "SW"}  # who celebrates turns to the camera
LEVELS = {0, 36, 73, 109, 146, 182, 219, 255}
PUBLIC = preview.ROOT.parent.parent / "public" / "assets" / "characters"


def check_colours(colours, stored=True):
    """At most 15, all on the console's 9-bit grid. The kit stored in the file needs 15 different ones."""
    if len(colours) > 15:
        raise ValueError(f"{len(colours)} colours, 15 fit")
    if stored and len({c.upper() for c in colours}) != len(colours):
        raise ValueError("two slots share a colour, the game could not tell them apart")
    for c in colours:
        if not {int(c[i : i + 2], 16) for i in (0, 2, 4)} <= LEVELS:
            raise ValueError(f"{c} is not on the 9-bit colour grid")


def trim(slots, foot):
    """Cut away the clear border. Returns the box and the foot point from its corner, outside when the feet are up."""
    ys, xs = np.nonzero(slots)
    if len(ys) == 0:
        raise ValueError("a frame without a single pixel")
    y, x = ys.min(), xs.min()
    return slots[y : ys.max() + 1, x : xs.max() + 1], (int(foot[0] - x), int(foot[1] - y))


def shelves(sizes, width):
    """Places for boxes ``(height, width)``, one clear pixel between them.

    In the order they come, not tallest first: a frame next to the one before it is what the packer finds again.
    """
    places, x, y, tall, right = [], 0, 0, 0, 0
    for h, w in sizes:
        if x + w > width:
            x, y, tall = 0, y + tall + 1, 0
        places.append((x, y))
        x, tall, right = x + w + 1, max(tall, h), max(right, x + w)
    return places, (right, y + tall)


def png(slots, colours):
    """A PNG with a palette. Slot 0 is clear.

    Written by hand because picture libraries guess at filters that only hurt drawings in flat colours: this way the
    file is a fifth smaller, and Zopfli, which searches longer than they do, takes off another twelfth. The sheets
    only stay under their size limit with both, so there is no quiet second way.
    """
    from zopfli.zlib import compress  # here, so that looking and filming do without it

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    h, w = slots.shape
    rows = np.hstack([np.zeros((h, 1), np.uint8), slots.astype(np.uint8)]).tobytes()  # each row starts with "no filter"
    return b"".join(
        [
            b"\x89PNG\r\n\x1a\n",
            chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 3, 0, 0, 0)),
            chunk(b"PLTE", bytes([0, 0, 0]) + b"".join(bytes.fromhex(c) for c in colours)),
            chunk(b"tRNS", b"\0"),
            chunk(b"IDAT", compress(rows)),
            chunk(b"IEND", b""),
        ]
    )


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
        sheet[y : y + box.shape[0], x : x + box.shape[1]] = box
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_bytes(png(sheet, colours))
    return [[*places[k], box.shape[1], box.shape[0], *foot] for k, (box, foot) in zip(which, frames)]


def about(move, st):
    """Timing and events of a move."""
    clip = moves.clip(move, st)
    note = {
        "loop": moves.loops(move),
        "ms": [shot["ms"] for shot in clip],
        "events": {str(i): shot["event"] for i, shot in enumerate(clip) if shot.get("event")},
    }
    if move in moves.STRIDES:
        note["ground"] = round(moves.ground_per_cycle(st))
    return note


def meeting(st):
    """Where two locked bodies meet on the grass, for each facing: from his foot point, in pixels of the full size.

    Right and down, as the picture has it. Two bodies are locked when these points of both lie on each other.
    """
    spot = np.array([-moves_block.ASIDE / 2, st["body"]["reach"], 0]) * st.get("fit", 1.0)
    seen = [view.basis(facing, st["camera"]) @ spot for facing in FACINGS]
    return [[round(float(right), 1), round(float(-up), 1)] for right, up, _ in seen]


def blocking(st):
    """What the file says about blocks, in pixels at full size, as large as this man is drawn (``fit``).

    Nothing for a man who has no ``reach``: he does not block.
    """
    if "reach" not in st["body"]:
        return None
    fit = st.get("fit", 1.0)
    reach, aside = round(st["body"]["reach"] * fit, 1), round(moves_block.ASIDE * fit, 1)
    return {"reach": reach, "aside": aside, "meet": meeting(st)}


def pack(cid, out=PUBLIC, names=None, sizes=None):
    st = preview.settings(cid)
    palette = st["palette"]
    slots = palette["slots"]
    sizes = sizes or view.SIZES
    names = names or moves.names(st)
    facts.check(cid, st, names, sizes, FACINGS, facts.ZOOM)
    check_colours(palette["home"])
    check_colours(palette["away"], stored=False)
    note = {
        "format": 1,
        "id": st["id"],
        "name": st["name"],
        "team": st["team"],
        "role": st["role"],
        "number": st.get("number"),
        "tall": round(st["height"] * st.get("fit", 1.0)),
        "colours": {
            "slots": slots,
            "kit": [i + 1 for i, n in enumerate(slots) if n.startswith(("kit", "trim"))],
            "home": palette["home"],
            "away": palette["away"],
        },
        **({"block": block} if (block := blocking(st)) else {}),
        "facings": FACINGS,
        "frame": FRAME,
        "moves": {move: about(move, st) for move in names},
        "sizes": {},
    }
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as desk:
        for size in sizes:
            name = f"{cid}-{round(size * 100)}.png"
            frames = write_size(Path(desk) / name, cid, st, names, size)
            note["sizes"][f"{size:g}"] = {"sheet": name, "frames": frames}
        (Path(desk) / f"{cid}.json").write_text(to_json(note) + "\n")
        for file in sorted(Path(desk).iterdir()):
            print(f"{file.name}: {file.stat().st_size // 1024} KB")
            file.replace(out / file.name)
    return note


def side_of(move, facing):
    """The side a move is shown from. This saves a quarter of all pictures, and a man on the ground reads best so."""
    sides = ASLANT if move in moves.FLAT else TO_US if move in moves.SHOW else {}
    return sides.get(facing, facing)


def write_size(path, cid, st, names, size):
    """The sheet of one drawn size. Returns the numbers of its frames: facing by facing, frame by frame, in one row.

    A frame that another move has anyway, like the stance at the end of getting up, is taken from its own side.
    """
    flat, keys, held, known = [], [], [], set()
    for move in names:
        samples, meta = facts.load(cid, move, size, st)
        a = preview.finish(samples, meta, st, FACINGS)
        for d, facing in enumerate(FACINGS):
            for f, shot in enumerate(moves.clip(move, st)):
                side, picture = facing, trim(a[f, d], meta["cell"]["anchor"])
                if side_of(move, facing) != facing and picture[0].tobytes() not in known:
                    side = side_of(move, facing)
                    picture = trim(a[f, FACINGS.index(side)], meta["cell"]["anchor"])
                known.add(picture[0].tobytes())
                flat.append(picture)
                keys.append(move)
                one = facts.one(samples, meta, f, side)
                held.append(scene.held_ball(st, shot["pose"], view.turned(side, shot["pose"]), one, meta))
    frames = {move: [] for move in names}
    for move, place, ball in zip(keys, write_sheet(path, flat, st["palette"]["home"]), held):
        frames[move] += [int(v) for v in place + ball]
    return frames


def to_json(value, pad=0):
    """A line for each name and each list, so that thousands of numbers stay a short file."""
    if not isinstance(value, dict) or not value:
        return json.dumps(value, separators=(",", ":"))
    rows = [" " * (pad + 2) + json.dumps(k) + ": " + to_json(v, pad + 2) for k, v in value.items()]
    return "{\n" + ",\n".join(rows) + "\n" + " " * pad + "}"
