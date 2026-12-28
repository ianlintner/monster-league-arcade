"""Turn a painted picture into console pixels: real size, few colours, 9-bit colour grid.

Used by build.py. Needs numpy and Pillow only.
"""
import numpy as np
from PIL import Image

LEVELS = np.array([0, 36, 73, 109, 146, 182, 219, 255])
GRID = np.array([(r, g, b) for r in LEVELS for g in LEVELS for b in LEVELS])


def to_lab(rgb):
    """sRGB 0-255 array (..., 3) to CIE Lab."""
    c = np.asarray(rgb, dtype=np.float64) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(np.maximum(xyz, 1e-9)), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


GRID_LAB = to_lab(GRID)


def pick_palette(rgb, count, force=(), accent=3.0):
    """Best `count` console colours for the pixels in `rgb` (N, 3). `force` colours always stay in.

    Bright saturated pixels (eyes, sparks) count `accent` times so small glows survive.
    """
    q = (np.asarray(rgb) // 12).astype(np.int64)
    key, n = np.unique(q[:, 0] * 1024 + q[:, 1] * 32 + q[:, 2], return_counts=True)
    c = np.stack([key // 1024, (key // 32) % 32, key % 32], -1) * 12 + 6
    lab = to_lab(c)
    chroma = np.hypot(lab[:, 1], lab[:, 2])
    w = n * np.where((chroma > 45) & (lab[:, 0] > 60), accent, 1.0)
    dist = ((lab[:, None] - GRID_LAB[None]) ** 2).sum(-1)  # histogram colours x 512
    chosen = [int(np.abs(GRID - np.array(f)).sum(-1).argmin()) for f in force]
    best = dist[:, chosen].min(1) if chosen else np.full(len(c), 1e9)
    while len(chosen) < count:
        gain = (w[:, None] * np.minimum(dist, best[:, None])).sum(0)
        gain[chosen] = np.inf
        chosen.append(int(gain.argmin()))
        best = np.minimum(best, dist[:, chosen[-1]])
    fixed = len(force)
    for _ in range(12):  # swap search: replace one colour at a time while it helps
        moved = False
        for i in range(fixed, count):
            rest = chosen[:i] + chosen[i + 1:]
            other = dist[:, rest].min(1)
            cost = (w[:, None] * np.minimum(dist, other[:, None])).sum(0)
            cost[rest] = np.inf
            j = int(cost.argmin())
            if j != chosen[i] and cost[j] < cost[chosen[i]] - 1e-6:
                chosen[i], moved = j, True
        if not moved:
            break
    return GRID[chosen]


def reduce(im, size, palette, dark=0.42, sharpen=0.6):
    """Shrink an RGBA picture to `size` and return palette indices (-1 = clear).

    Every cell takes the colour most of its area votes for, so edges stay crisp instead of
    turning into in-between shades. A cell that is `dark` or more outline stays outline.
    """
    w, h = size
    ss = 6
    big = im.convert("RGBA").resize((w * ss, h * ss), Image.LANCZOS)
    a = np.asarray(big).astype(np.float64)
    rgb, alpha = a[..., :3], a[..., 3] / 255
    small = np.asarray(im.convert("RGBA").resize((w, h), Image.BOX)).astype(np.float64)
    plab = to_lab(palette)
    lab = to_lab(rgb)
    # vote of each sample, in blocks to stay small in memory
    idx = np.empty(alpha.shape, dtype=np.int64)
    for y in range(0, h * ss, 48):
        idx[y:y + 48] = ((lab[y:y + 48, :, None] - plab) ** 2).sum(-1).argmin(-1)
    n = len(palette)
    votes = np.zeros((h, w, n))
    cy, cx = np.mgrid[0:h * ss, 0:w * ss]
    centre = 1 - 0.5 * np.maximum(np.abs((cy % ss) - (ss - 1) / 2), np.abs((cx % ss) - (ss - 1) / 2)) / (ss / 2)
    np.add.at(votes, (cy // ss, cx // ss, idx), centre * alpha)
    votes /= votes.sum(-1, keepdims=True) + 1e-9
    # agreement with the cell's mean colour, pulled away from the neighbourhood mean (sharpen)
    mean = small[..., :3]
    pad = np.pad(mean, ((1, 1), (1, 1), (0, 0)), mode="edge")
    blur = sum(pad[1 + dy:h + 1 + dy, 1 + dx:w + 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
    target = to_lab(np.clip(mean + sharpen * (mean - blur), 0, 255))
    near = np.exp(-((target[:, :, None] - plab) ** 2).sum(-1) / (2 * 14.0 ** 2))
    out = (votes * 1.0 + near * 0.9).argmax(-1)
    lum = plab[:, 0]
    darkest = int(lum.argmin())
    shade = votes[..., lum < 14].sum(-1)
    out = np.where(shade >= dark, np.where(votes[..., darkest] >= shade * 0.5, darkest, out), out)
    out[small[..., 3] < 128] = -1
    return out


def clean(idx, keep=()):
    """Drop single stray pixels: one that no neighbour shares takes the most common neighbour colour."""
    h, w = idx.shape
    out = idx.copy()
    for y in range(h):
        for x in range(w):
            v = idx[y, x]
            if v in keep:
                continue
            box = idx[max(0, y - 1):y + 2, max(0, x - 1):x + 2].ravel()
            if (box == v).sum() > 1:
                continue
            others = box[(box != v)]
            vals, n = np.unique(others, return_counts=True)
            out[y, x] = vals[n.argmax()]
    return out


def outline(idx, colour):
    """Give the silhouette a one-pixel outline (inside the shape) in palette index `colour`."""
    solid = np.pad(idx >= 0, 1)
    edge = ~(solid[:-2, 1:-1] & solid[2:, 1:-1] & solid[1:-1, :-2] & solid[1:-1, 2:])
    out = idx.copy()
    out[(idx >= 0) & edge] = colour
    return out


def paint(idx, palette):
    """Palette indices back to an RGBA picture."""
    p = np.vstack([np.asarray(palette), [0, 0, 0]])
    rgb = p[idx]
    return Image.fromarray(np.dstack([rgb, np.where(idx >= 0, 255, 0)]).astype(np.uint8), "RGBA")
