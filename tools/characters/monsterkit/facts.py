"""The samples on disk: where they lie, what they were taken with, and whether that still holds."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np

from . import choose, moves, view

ROOT = Path(__file__).resolve().parent.parent
ZOOM = 8  # samples per pixel, across and down, that finished sheets are made from
# Settings that only matter once the samples are there: colours, marks and names. All others shape the samples.
LATER = {"palette", "materials", "style", "marks", "number", "id", "name", "team", "role", "height", "paint"}
SHAPERS = [  # the code that shapes them too. The files with moves only write poses, and ``poses`` looks at those.
    "render_blender.py",
    *(
        f"monsterkit/{name}.py"
        for name in (
            "body",
            "parts_extra",
            "parts_head",
            "parts_limbs",
            "parts_torso",
            "resolve",
            "rig",
            "shapes",
            "view",
        )
    ),
]
CODE = hashlib.sha256(b"".join((ROOT / name).read_bytes() for name in SHAPERS)).hexdigest()


class Stale(Exception):
    """Samples that are missing, or that do not belong to the settings."""


def file_of(cid, move, size):
    return ROOT / "build" / choose.monster(cid) / "facts" / f"{move}@{size:g}.npz"


def poses(st, move):
    """All that a move has to say to Blender: its poses as each side of the sheet sees them, and the open hands.

    In whole ten-thousandths, cut at an odd place: the computer with Blender may round the last digit another way.
    """

    def whole(v):
        if isinstance(v, dict):
            return {k: whole(x) for k, x in v.items()}
        if isinstance(v, (list, tuple)):
            return [whole(x) for x in v]
        return v if isinstance(v, str) or v is None else int(np.floor(v * 1e4 + 0.318))

    turns = view.HEADINGS.values()
    return whole([[*(moves.seen_from(s["pose"], h) for h in turns), s.get("hands")] for s in moves.clip(move, st)])


def recipe(st, move, size):
    """A fingerprint of all that decides what the samples of one move look like: body, poses, camera, code."""
    shape = {k: v for k, v in st.items() if k not in LATER and k != "moves"}
    text = json.dumps([shape, move, poses(st, move), f"{size:g}", CODE], sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def check(cid, st, names, sizes, dirs=(), zoom=None):
    """Raise ``Stale`` unless there are samples of all these moves, sizes and sides, taken with these settings."""
    wrong = []
    for file, now in ((file_of(cid, m, s), recipe(st, m, s)) for s in sizes for m in names):
        if not file.exists():
            wrong.append(f"{file.name} is missing")
            continue
        with np.load(file) as z:
            meta = json.loads(str(z["meta"]))
        lacking = [d for d in dirs if d not in meta["dirs"]]
        if meta.get("recipe") != now:
            wrong.append(f"{file.name} was taken with other settings")
        elif lacking:
            wrong.append(f"{file.name} lacks {', '.join(lacking)}")
        elif zoom and meta["zoom"] != zoom:
            wrong.append(f"{file.name} was taken with zoom {meta['zoom']}, not {zoom}")
    if wrong:
        raise Stale(f"{cid} needs new samples: {'; '.join(wrong)}")


def one(samples, meta, frame, direction):
    """The samples of a single picture."""
    return {k: v[frame, meta["dirs"].index(direction)] for k, v in samples.items()}


def load(cid, move, size, st, dirs=()):
    """The samples of a move, each an array (frame, direction, height, width), and the notes that go with them."""
    check(cid, st, [move], [size], dirs)
    with np.load(file_of(cid, move, size)) as z:
        return {k: z[k] for k in z.files if k != "meta"}, json.loads(str(z["meta"]))
