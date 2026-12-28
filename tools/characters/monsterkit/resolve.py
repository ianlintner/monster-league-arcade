"""From fine samples to final pixels: every sprite pixel picks one material, one part, one normal.

The scene is sampled ``zoom`` times finer than the sprite. A plain shrink would average those
samples into mud. Here each final pixel lets its samples vote, small important things (eyes,
teeth, spikes) get a louder voice, and only the winners decide how the pixel is lit.
"""

from __future__ import annotations

import numpy as np

LABELS = [
    "none",
    "dark",
    "kit",
    "cloth",
    "fold",
    "trim",
    "bone",
    "spike",
    "tooth",
    "eye",
    "metal",
    "skin",
    "sore",
    "cream",
    "creamShade",
    "boot",
    "bootCap",
    "sole",
    "pants",
    "lite",
    "crease",
    "seam",
    "hollow",
    "shade",
    "mud",
    "strap",
    "leather",
    "shell",
    "ball",
    "lace",
    "hair",
    "scarf",
    "wood",
    "steel",
]
INDEX = {n: i for i, n in enumerate(LABELS)}
VOICE = {
    "lace": 1.6,
    "eye": 4.0,
    "tooth": 1.8,
    "spike": 1.5,
    "trim": 1.25,
    "metal": 1.9,
    "cream": 1.3,
    "sore": 1.1,
}
LINES = ("fold", "lite", "crease", "seam", "hollow")  # modelled about 0.7 pixels wide, see weights()
FACTS = ("label", "part", "cover", "share", "normal", "light", "sky", "depth", "grain")


def weights(extra=None, size=1.0):
    """How loud each label votes. A line of width w that needs a share of w / 2 always wins one pixel
    (two only when it sits right on a border), so thin lines never break, wherever they fall.
    """
    w = np.ones(len(LABELS))
    line = 2 / (0.7 * size) - 1
    for k, v in {**VOICE, **dict.fromkeys(LINES, line), **(extra or {})}.items():
        w[INDEX[k]] = v
    w[0] = 0.0
    return w


def resolve(samples, zoom, voice):
    """``samples`` holds full-size arrays: label, part, normal (camera), light, sky, depth, grain."""
    lab = samples["label"]
    h, w = lab.shape[0] // zoom, lab.shape[1] // zoom
    n = h * w

    def blocks(a):
        tail = a.shape[2:]
        a = a[: h * zoom, : w * zoom].reshape(h, zoom, w, zoom, *tail)
        return np.moveaxis(a, 1, 2).reshape(n, zoom * zoom, *tail)

    lb = blocks(lab).astype(np.int64)
    pt = blocks(samples["part"]).astype(np.int64)
    pix = np.arange(n)[:, None]
    solid = lb > 0
    cover = solid.mean(1)
    count = np.bincount((pix * len(LABELS) + lb).ravel(), minlength=n * len(LABELS)).reshape(n, -1)
    score = count * voice[None]
    win = score.argmax(1)
    hit = lb == win[:, None]
    # Among the winning material keep the part that covers most, so normals never mix parts.
    top = int(pt.max()) + 1
    pc = np.bincount((pix * top + np.where(hit, pt, 0)).ravel(), minlength=n * top).reshape(n, -1)
    pc[:, 0] = 0
    part = pc.argmax(1)
    use = hit & (pt == part[:, None]) & solid
    k = np.maximum(use.sum(1), 1)

    def mean(a):
        a = blocks(a)
        m = use if a.ndim == 2 else use[..., None]
        return (a * m).sum(1) / (k if a.ndim == 2 else k[:, None])

    normal = mean(samples["normal"])
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-9
    out = {
        "label": np.where(cover > 0, win, 0).astype(np.uint8),
        "part": part.astype(np.uint8),
        "cover": np.round(cover * 255).astype(np.uint8),
        "share": np.round(use.sum(1) / (zoom * zoom) * 255).astype(np.uint8),
        "normal": np.round(normal * 127).astype(np.int8),
        "light": np.round(np.clip(mean(samples["light"]), 0, 1) * 255).astype(np.uint8),
        "sky": np.round(np.clip(mean(samples["sky"]), 0, 1) * 255).astype(np.uint8),
        "depth": mean(samples["depth"]).astype(np.float16),
        "grain": np.round(np.clip(mean(samples["grain"]), -1, 1) * 127).astype(np.int8),
    }
    return {a: v.reshape(h, w, *v.shape[1:]) for a, v in out.items()}


def save(path, frames, meta):
    """One file per move and size: arrays of shape (frame, direction, height, width)."""
    data = {k: np.stack([np.stack([d[k] for d in f]) for f in frames]) for k in FACTS}
    np.savez_compressed(path, meta=np.array(meta), **data)
