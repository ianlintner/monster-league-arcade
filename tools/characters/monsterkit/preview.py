"""Pictures for judging: finished frames on grass, enlarged with whole pixels."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

from . import choose, decals, facts, moves, tones, view
from .body import merge
from .rig import Rig

ROOT = facts.ROOT
GRASS = (62, 76, 32)


def settings(cid):
    """A monster's settings. The colour table ``[name, home, away]`` comes back as three lists."""
    file = ROOT / "settings" / f"{choose.monster(cid)}.json"
    st = json.loads(file.read_text()) if file.exists() else {}
    if st.get("id") != cid:
        raise ValueError(f"no file in settings describes a monster with the ID {cid!r}")
    rows = st["palette"]
    st["palette"] = {"slots": [r[0] for r in rows], "home": [r[1] for r in rows], "away": [r[-1] for r in rows]}
    return st


def style_of(st):
    base = json.loads((ROOT / "settings" / "style.json").read_text())
    return merge(merge(base, st.get("style")), {"materials": st["materials"]})


def colours(st, kit="home"):
    """Slot number to RGBA. Slot 0 is clear."""
    out = np.zeros((256, 4), np.uint8)
    for i, c in enumerate(st["palette"][kit]):
        out[i + 1] = [int(c[j : j + 2], 16) for j in (0, 2, 4)] + [255]
    return out


def finish(samples, meta, st, dirs):
    """Samples of a move to slot pictures: array (frame, direction, height, width)."""
    style, rig = style_of(st), Rig(st["body"])
    out = []
    for f, shot in enumerate(moves.clip(meta["move"], st)):
        row = []
        for d in dirs:
            side = view.turned(d, shot["pose"])
            joints = rig.solve(moves.seen_from(shot["pose"], view.HEADINGS[side]))
            one = facts.one(samples, meta, f, d)
            one["behind"] = tones.behind(one, st["camera"]["tilt"], meta["cell"]["px"])
            slots = tones.finish(one, style, meta["parts"])
            row.append(decals.draw(slots, one, meta, st, joints, side, meta["size"]))
        out.append(row)
    return np.array(out)


def finished(cid, move, size, st=None, dirs=None):
    """The finished frames of a move and their notes, for looking at them."""
    st = st or settings(cid)
    samples, meta = facts.load(cid, move, size, st, dirs or ())
    meta["dirs"], a = dirs or meta["dirs"], finish(samples, meta, st, dirs or meta["dirs"])
    return a, meta


def crop_box(a):
    """Smallest box that holds every frame."""
    m = (a > 0).reshape(-1, *a.shape[-2:]).any(0)
    ys, xs = np.nonzero(m)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def poses(cid, names, dirs, sizes, out, scale=6, back="grass"):
    st = settings(cid)
    pal = colours(st)
    rows = []
    for size in sizes:
        for move in names:
            a, meta = finished(cid, move, size, st, dirs)
            x0, y0, x1, y1 = crop_box(a)
            a = np.pad(a[:, :, y0:y1, x0:x1], ((0, 0), (0, 0), (2, 2), (2, 2)))
            for d in range(a.shape[1]):
                rows.append(np.concatenate(list(a[:, d]), 1))
            hs = [int((f > 0).any(1).sum()) for f in a[:, 0]]
            print(move, size, meta["dirs"], "cell", a.shape[-1], "x", a.shape[-2], "heights", hs)
    w = max(r.shape[1] for r in rows)
    pic = np.concatenate([np.pad(r, ((0, 0), (0, w - r.shape[1]))) for r in rows])
    save(pic, pal, out, scale, back)


def save(pic, pal, out, scale=6, back="grass"):
    rgba = pal[pic]
    ground = np.full((*pic.shape, 3), GRASS if back == "grass" else (255, 255, 255), np.uint8)
    rgb = np.where(rgba[..., 3:] > 0, rgba[..., :3], ground).astype(np.uint8)
    im = Image.fromarray(rgb)
    im = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    im.save(out)
    print("wrote", out, im.size)
