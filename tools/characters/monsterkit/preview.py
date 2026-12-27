"""Pictures for judging: finished frames on grass, enlarged with whole pixels."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

from . import decals, moves, tones, view
from .body import merge
from .rig import Rig

ROOT = Path(__file__).resolve().parent.parent
GRASS = (62, 76, 32)


def settings(cid):
    """A monster's settings. The colour table ``[name, home, away]`` comes back as three lists."""
    st = json.loads((ROOT / "settings" / f"{cid}.json").read_text())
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
        out[i + 1] = [int(c[j:j + 2], 16) for j in (0, 2, 4)] + [255]
    return out


def load(cid, move, size, kind="facts"):
    z = np.load(ROOT / "build" / cid / kind / f"{move}@{size:g}.npz")
    meta = json.loads(str(z["meta"]))
    return {k: z[k] for k in z.files if k != "meta"}, meta


def finished(cid, move, size, st=None, dirs=None, kind="facts"):
    """All frames of a move as slot pictures: array (frame, direction, height, width) and its notes."""
    st = st or settings(cid)
    facts, meta = load(cid, move, size, kind)
    style = style_of(st)
    pick = [meta["dirs"].index(d) for d in dirs] if dirs else range(len(meta["dirs"]))
    rig = Rig(st["body"])
    clip = [{"pose": moves.skin_pose(st)}] if move == "skin" else moves.clip(move, st)
    out = []
    for f, shot in enumerate(clip):
        row = []
        for d in pick:
            joints = rig.solve(moves.seen_from(shot["pose"], view.HEADINGS[meta["dirs"][d]]))
            one = {k: v[f, d] for k, v in facts.items()}
            one["behind"] = tones.behind(one, st["camera"]["tilt"], meta["cell"]["px"])
            slots = tones.finish(one, style, meta["parts"])
            if not meta["fine"]:
                slots = decals.draw(slots, one, meta, st, joints, meta["dirs"][d], size)
            row.append(slots)
        out.append(row)
    meta["dirs"] = [meta["dirs"][i] for i in pick]
    return np.array(out), meta


def crop_box(a):
    """Smallest box that holds every frame."""
    m = (a > 0).reshape(-1, *a.shape[-2:]).any(0)
    ys, xs = np.nonzero(m)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def poses(cid, moves, dirs, sizes, out, scale=6, back="grass", kind="facts"):
    st = settings(cid)
    pal = colours(st)
    rows = []
    for size in sizes:
        for move in moves:
            a, meta = finished(cid, move, size, st, dirs, kind)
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
