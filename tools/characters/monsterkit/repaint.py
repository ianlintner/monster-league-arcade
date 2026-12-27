"""Route 2: give rendered frames to an image model as pose guides and bring its paintings back.

The model repaints up to four frames per picture. Each painted figure is lined up with its guide,
then every sprite pixel takes the palette colour most of its painted samples ask for.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from . import preview, tones

CELL = (768, 512)


def painter():
    """The painting call lives in another repository; PAINT_TOOLS names its folder."""
    sys.path.insert(0, os.environ["PAINT_TOOLS"])
    from ai_sheet import codex_image

    return codex_image


def lab(rgb):
    """sRGB (0-255) to CIE Lab, for honest colour distances."""
    c = np.asarray(rgb, float) / 255
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    x = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(x > 0.008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def ramps(slots, pal):
    """Slot numbers and Lab colours of every material, dark to light."""
    out = {}
    for i, n in enumerate(slots):
        out.setdefault(n.rstrip("0123456789"), []).append(i + 1)
    return [(np.array(ids), lab(pal[ids, :3])) for ids in out.values()]


def to_palette(rgb, slots, pal, ink=9.0):
    """Painted colours to slots: hue picks the material, brightness alone picks the tone.

    An image model never hits our exact hues. Matching whole colours would send a slightly too
    red purple to the wrong tone, so the nearest material ramp is found first.
    """
    px = lab(rgb.reshape(-1, 3))
    best, dist = np.zeros(len(px), np.uint8), np.full(len(px), np.inf)
    for ids, ramp in ramps(slots, pal):
        a, b = (ramp[:-1], ramp[1:]) if len(ramp) > 1 else (ramp, ramp)
        ab = b - a
        t = np.clip(((px[:, None] - a) * ab).sum(-1) / np.maximum((ab * ab).sum(-1), 1e-9), 0, 1)
        d = np.linalg.norm(px[:, None] - (a + t[..., None] * ab), axis=-1).min(1)
        tone = np.abs(px[:, :1] - ramp[None, :, 0]).argmin(1)
        near = d < dist
        best[near], dist[near] = ids[tone[near]], d[near]
    best[px[:, 0] < ink] = tones.INK
    return best.reshape(rgb.shape[:-1])


def families(slots):
    """Slot families from their names: ``kit0..kit4`` is one family, ``ink`` another."""
    names = [n.rstrip("0123456789") for n in slots]
    order = list(dict.fromkeys(names))
    return np.array([-1] + [order.index(n) for n in names] + [-1] * (15 - len(names)))


def vote(slots, solid, zoom, family, least=0.3, voice=None, punch=1.15):
    """Final pixels from painted samples.

    First the materials vote (dark, cloth, bone, ...), then the winner's samples agree on one tone.
    Voting on single colours instead would let the flat dark lines win everywhere.
    """
    h, w = slots.shape[0] // zoom, slots.shape[1] // zoom
    n, cells = h * w, zoom * zoom

    def blocks(a):
        return a[: h * zoom, : w * zoom].reshape(h, zoom, w, zoom).transpose(0, 2, 1, 3).reshape(n, cells)

    count = np.bincount((np.arange(n)[:, None] * 16 + blocks(slots)).ravel(), minlength=n * 16).reshape(n, 16).astype(float)
    painted = cells - count[:, 0]
    count[:, 0] = 0
    top = family.max() + 1
    loud = np.ones(top) if voice is None else voice
    by_family = np.stack([count[:, family == k].sum(1) * loud[k] for k in range(top)], 1)
    win = by_family.argmax(1)
    out = np.zeros(n, np.uint8)
    for k in range(top):
        ids = np.nonzero(family == k)[0]
        here = win == k
        c = count[here][:, ids]
        tone = (c * np.arange(len(ids))).sum(1) / np.maximum(c.sum(1), 1e-9)
        mid = (len(ids) - 1) / 2
        out[here] = ids[np.clip(np.round(mid + (tone - mid) * punch), 0, len(ids) - 1).astype(int)]
    enough = painted >= least * np.maximum(blocks(solid).sum(1), 1)
    return np.where(enough & (painted > 0), out, 0).reshape(h, w)


def grid(n):
    return (1, 1) if n == 1 else (2, 1) if n == 2 else (2, 2)


def guide(frames, pal, k=8):
    """Frames enlarged with hard pixels, one per cell, all standing on the same line of the cell."""
    cols, rows = grid(len(frames))
    sheet = Image.new("RGB", (CELL[0] * cols, CELL[1] * rows), (255, 255, 255))
    boxes = []
    for i, slots in enumerate(frames):
        rgba = Image.fromarray(np.repeat(np.repeat(pal[slots], k, 0), k, 1), "RGBA")
        cx, cy = (i % cols) * CELL[0], (i // cols) * CELL[1]
        x, y = cx + (CELL[0] - rgba.width) // 2, cy + (CELL[1] - rgba.height) // 2
        sheet.paste(rgba, (x, y), rgba)
        boxes.append((x, y, rgba.width, rgba.height))
    return sheet, boxes


def line_up(painted, guide_mask, k):
    """Find the scale and shift that lay the painted figure over its guide. Returns crops per sprite pixel."""
    a = np.array(painted.getchannel("A")) > 127
    ys, xs = np.nonzero(a)
    gy, gx = np.nonzero(guide_mask)
    best = None
    base = (np.ptp(gy) + 1) * k / (np.ptp(ys) + 1)
    foot = np.array([(xs.min() + xs.max()) / 2, ys.max()])
    goal = np.array([(gx.min() + gx.max() + 1) / 2, gy.max() + 1]) * k
    h, w = guide_mask.shape
    small = Image.fromarray((a * 255).astype(np.uint8))
    for s in base * np.linspace(0.92, 1.08, 9):
        q = np.array(small.resize((max(1, round(a.shape[1] * s / k)), max(1, round(a.shape[0] * s / k))), Image.BOX)) > 127
        for dx in range(-3, 4):
            for dy in range(-3, 4):
                ox, oy = np.round(goal / k - foot * s / k).astype(int) + [dx, dy]
                y0, x0 = max(oy, 0), max(ox, 0)
                y1, x1 = min(oy + q.shape[0], h), min(ox + q.shape[1], w)
                if y1 <= y0 or x1 <= x0:
                    continue
                m = np.zeros_like(guide_mask)
                m[y0:y1, x0:x1] = q[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
                iou = (m & guide_mask).sum() / max((m | guide_mask).sum(), 1)
                if best is None or iou > best[0]:
                    best = (iou, s, ox, oy)
    return best


def to_slots(painted, fit, shape, palette, slots, zoom=8, cover=0.5, keep_ink=True):
    """Painted figure to a slot picture on the sprite grid by majority vote."""
    _, s, ox, oy = fit
    k = 8
    size = (round(painted.width * s / k * zoom), round(painted.height * s / k * zoom))
    im = np.array(painted.resize(size, Image.LANCZOS))
    h, w = shape
    full = np.zeros((h * zoom, w * zoom, 4), np.uint8)
    y0, x0 = max(oy * zoom, 0), max(ox * zoom, 0)
    y1, x1 = min(oy * zoom + im.shape[0], h * zoom), min(ox * zoom + im.shape[1], w * zoom)
    full[y0:y1, x0:x1] = im[y0 - oy * zoom:y1 - oy * zoom, x0 - ox * zoom:x1 - ox * zoom]
    solid = full[..., 3] > 127
    near = to_palette(full[..., :3], slots, palette)
    near[~solid] = 0
    part = solid.reshape(h, zoom, w, zoom).mean((1, 3))
    out = np.where(part >= cover, vote(near, solid, zoom, families(slots)), 0).astype(np.uint8)
    return tones.outline(out, out > 0) if keep_ink else out


def split(img, n):
    cols, rows = grid(n)
    w, h = img.size
    return [img.crop((c * w // cols, r * h // rows, (c + 1) * w // cols, (r + 1) * h // rows))
            for r in range(rows) for c in range(cols)][:n]


def repaint(frames, pal, names, prompt, style_images, out, call=None):
    """Paint up to four frames. Keeps the raw painting next to the results for review."""
    sheet, _ = guide(frames, pal)
    raw = Path(out)
    if not raw.exists():
        img = (call or painter())(prompt, [*style_images, sheet])
        raw.parent.mkdir(parents=True, exist_ok=True)
        img.save(raw)
    img = Image.open(raw).convert("RGBA")
    done = []
    for cell, slots in zip(split(img, len(frames)), frames):
        fit = line_up(cell, slots > 0, 8)
        done.append((to_slots(cell, fit, slots.shape, pal, names), round(float(fit[0]), 3)))
    return done


def load_frames(cid, move, dirs, size=1.0):
    st = preview.settings(cid)
    a, meta = preview.finished(cid, move, size, st, dirs)
    return a, meta, preview.colours(st)
