"""Simple bold solids as numpy triangle meshes, and a way to paint labels on their faces.

Everything a monster is made of comes from here. Sizes are final pixels, so a radius of 2 is
four pixels across on the finished sprite. Detail is painted on (labels), not sculpted, unless
it changes the outline.
"""

from __future__ import annotations

import numpy as np


class Mesh:
    """Triangles with one label per face. ``smooth`` decides how the light rolls over it."""

    def __init__(self, v, f, label, smooth=True):
        self.v = np.asarray(v, float)
        self.f = np.asarray(f, int)
        self.label = np.full(len(self.f), label, dtype=object)
        self.smooth = smooth

    def centres(self):
        return self.v[self.f].mean(axis=1)

    def paint(self, label, where):
        """Give faces a new label. ``where`` gets the face centres (x, y, z arrays)."""
        c = self.centres()
        mask = where(c[:, 0], c[:, 1], c[:, 2])
        self.label[mask] = label
        return self

    def cut(self, where):
        """Remove the faces for which ``where`` is true."""
        c = self.centres()
        keep = ~where(c[:, 0], c[:, 1], c[:, 2])
        self.f, self.label = self.f[keep], self.label[keep]
        return self

    def warp(self, fn):
        """Move points: ``fn(x, y, z)`` returns the new x, y, z."""
        self.v = np.stack(fn(self.v[:, 0].copy(), self.v[:, 1].copy(), self.v[:, 2].copy()), axis=1)
        return self

    def move(self, x=0, y=0, z=0):
        self.v = self.v + np.array([x, y, z], float)
        return self

    def turn(self, rot):
        self.v = self.v @ np.asarray(rot).T
        return self

    def scale(self, k):
        self.v = self.v * k
        return self

    def mirror(self):
        self.v = self.v * np.array([-1.0, 1, 1])
        self.f = self.f[:, ::-1]
        return self

    def bump(self, at, reach, height):
        """Raise a muscle (or press a hollow, with a negative height) round a point, away from the limb's axis."""
        d = self.v - np.asarray(at, float)
        k = height * np.exp(-((d / np.asarray(reach, float)) ** 2).sum(axis=1))
        out = self.v * [1.0, 1.0, 0.0]
        self.v = self.v + out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-6) * k[:, None]
        return self


def sculpt(mesh, bumps, side=1):
    """Muscles from a list of ``(x, y, z, reach, height)``; ``side`` -1 puts them on the other half of the body."""
    for x, y, z, reach, height in bumps:
        mesh.bump((side * x, y, z), reach, height)
    return mesh


def noise(points, cell, seed=0):
    """A soft random number from -1 to 1 for each point, always the same one: blotches about ``cell`` wide."""
    q = np.asarray(points, float) / cell + 11.7 * seed
    low = np.floor(q).astype(np.int64)
    u = q - low
    u = u * u * (3 - 2 * u)
    out = np.zeros(len(q))
    for corner in range(8):
        step = np.array([corner & 1, corner >> 1 & 1, corner >> 2])
        k = ((low + step) * [73856093, 19349663, 83492791]).sum(axis=1) + 40503 * seed
        k = ((k ^ (k >> 13)) * 1274126177) & 0x7FFFFFFF
        out += np.prod(np.where(step, u, 1 - u), axis=1) * (((k ^ (k >> 16)) & 0xFFFF) / 32767.5 - 1)
    return np.clip(1.5 * out, -1, 1)


def grain(points, seed, size=1.0):
    """How rough a surface is at each point: blotches two to three sprite pixels wide with smaller ones on top."""
    return 0.7 * noise(points, 2.6 / size, seed) + 0.3 * noise(points, 1.4 / size, seed + 5)


def join(meshes):
    v, f, lab, n = [], [], [], 0
    for m in meshes:
        v.append(m.v)
        f.append(m.f + n)
        lab.append(m.label)
        n += len(m.v)
    out = Mesh(np.concatenate(v), np.concatenate(f), "x", meshes[0].smooth)
    out.label = np.concatenate(lab)
    return out


def _grid_faces(rows, cols):
    r, c = np.meshgrid(np.arange(rows - 1), np.arange(cols), indexing="ij")
    a = (r * cols + c).ravel()
    b = (r * cols + (c + 1) % cols).ravel()
    d = ((r + 1) * cols + c).ravel()
    e = ((r + 1) * cols + (c + 1) % cols).ravel()
    return np.concatenate([np.stack([a, b, e], 1), np.stack([a, e, d], 1)])


def _pow(v, p):
    return np.sign(v) * np.abs(v) ** p


def ellipsoid(r, label, square=(2.0, 2.0), seg=(56, 28), smooth=True):
    """Rounded solid. ``square`` above 2 makes it boxier: (around, up and down)."""
    ea, eb = 2.0 / square[0], 2.0 / square[1]
    th = np.linspace(-np.pi / 2, np.pi / 2, seg[1])
    ph = np.linspace(0, 2 * np.pi, seg[0], endpoint=False)
    t, p = np.meshgrid(th, ph, indexing="ij")
    x = r[0] * _pow(np.cos(t), eb) * _pow(np.cos(p), ea)
    y = r[1] * _pow(np.cos(t), eb) * _pow(np.sin(p), ea)
    z = r[2] * _pow(np.sin(t), eb)
    v = np.stack([x.ravel(), y.ravel(), z.ravel()], 1)
    return Mesh(v, _grid_faces(seg[1], seg[0]), label, smooth)


def loft(rings, label, seg=48, steps=6, smooth=True, square=2.0, caps=True):
    """Tube along Z through rings ``(z, rx, ry[, cx[, cy[, square]]])``, rounded between them."""
    rows = [tuple(r) + (0.0, 0.0, square)[len(r) - 3 :] for r in rings]
    a = np.array(rows, float)
    if a[0, 0] > a[-1, 0]:
        a = a[::-1]
    if steps > 1 and len(a) > 1:
        t = np.linspace(0, len(a) - 1, (len(a) - 1) * steps + 1)
        a = _smooth_rows(a, t)
    ph = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    e = 2.0 / a[:, 5:6]
    x = a[:, 1:2] * _pow(np.cos(ph)[None], e) + a[:, 3:4]
    y = a[:, 2:3] * _pow(np.sin(ph)[None], e) + a[:, 4:5]
    z = np.repeat(a[:, 0:1], seg, 1)
    v = np.stack([x.ravel(), y.ravel(), z.ravel()], 1)
    f = _grid_faces(len(a), seg)
    if caps:
        n, last = len(v), (len(a) - 1) * seg
        v = np.concatenate([v, [[a[0, 3], a[0, 4], a[0, 0]], [a[-1, 3], a[-1, 4], a[-1, 0]]]])
        i = np.arange(seg)
        j = (i + 1) % seg
        bottom = np.stack([np.full(seg, n), j, i], 1)
        top = np.stack([np.full(seg, n + 1), last + i, last + j], 1)
        f = np.concatenate([f, bottom, top])
    return Mesh(v, f, label, smooth)


def _smooth_rows(a, t):
    """Catmull-Rom through the rings, so limbs swell instead of kinking."""
    i = np.clip(np.floor(t).astype(int), 0, len(a) - 2)
    u = (t - i)[:, None]
    p0, p1 = a[np.maximum(i - 1, 0)], a[i]
    p2, p3 = a[i + 1], a[np.minimum(i + 2, len(a) - 1)]
    m1, m2 = (p2 - p0) / 2, (p3 - p1) / 2
    h = 2 * u**3 - 3 * u**2 + 1, u**3 - 2 * u**2 + u, -2 * u**3 + 3 * u**2, u**3 - u**2
    out = h[0] * p1 + h[1] * m1 + h[2] * p2 + h[3] * m2
    out[:, 1:3] = np.maximum(out[:, 1:3], 0.02)
    out[:, 0] = np.interp(t, np.arange(len(a)), a[:, 0])
    return out


def tube(points, radius, label, seg=14, smooth=True):
    """Bar that follows a line of points. ``radius`` is one number or one per point."""
    p = np.asarray(points, float)
    rad = np.broadcast_to(np.asarray(radius, float), (len(p),))
    d = np.gradient(p, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
    ref = np.array([0.0, 0.0, 1.0]) if abs(d[:, 2]).mean() < 0.8 else np.array([0.0, 1.0, 0.0])
    a = np.cross(d, ref)
    a /= np.linalg.norm(a, axis=1, keepdims=True) + 1e-9
    b = np.cross(a, d)
    ph = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    ring = a[:, None] * np.cos(ph)[None, :, None] + b[:, None] * np.sin(ph)[None, :, None]
    v = (p[:, None] + ring * rad[:, None, None]).reshape(-1, 3)
    n = len(v)
    v = np.concatenate([v, p[:1], p[-1:]])
    i = np.arange(seg)
    j = (i + 1) % seg
    last = (len(p) - 1) * seg
    f = np.concatenate(
        [
            _grid_faces(len(p), seg)[:, ::-1],
            np.stack([np.full(seg, n), i, j], 1),
            np.stack([np.full(seg, n + 1), last + j, last + i], 1),
        ]
    )
    return Mesh(v, f, label, smooth)


def spike(base, direction, radius, height, label, seg=20, bend=0.0):
    """A tooth of bone: round foot, sharp tip, optionally bent backwards."""
    d = np.asarray(direction, float)
    d = d / np.linalg.norm(d)
    t = np.linspace(0, 1, 9)
    side = np.array([0.0, -1.0, 0.0]) - d * -d[1]
    n = np.linalg.norm(side)
    side = side / n if n > 1e-6 else np.zeros(3)
    pts = np.asarray(base, float) + d * (t * height)[:, None] + side * (bend * height * t**2)[:, None]
    return tube(pts, radius * (1 - t) ** 0.8 + 0.05, label, seg)


def long_bone(length, shaft, knob, label, seg=28, squash=0.85):
    """Cartoon bone along -Z from the origin: thin shaft, fat ends."""
    n = 25
    t = np.linspace(0, 1, n)
    ends = np.exp(-((t / 0.13) ** 2)) + np.exp(-(((1 - t) / 0.13) ** 2))
    r = shaft + (knob - shaft) * np.clip(ends, 0, 1)
    cap = np.sqrt(np.clip(1 - np.clip(np.abs(t - 0.5) * 2 - 0.9, 0, 1) ** 2 * 80, 0.05, 1))
    rings = [(-ti * length, ri * ci, ri * ci * squash) for ti, ri, ci in zip(t, r, cap)]
    return loft(rings, label, seg, steps=1)


def block(size, label, soft=5.0, seg=(48, 24), smooth=True):
    """Box with soft corners, given full width, depth and height."""
    return ellipsoid([s / 2 for s in size], label, (soft, soft), seg, smooth)
