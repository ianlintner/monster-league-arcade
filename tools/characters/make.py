#!/usr/bin/env python3
"""Makes monster sprites from a settings file.

make.py sample skeleton-qb --moves run --dirs N,S,E     # Blender, on the host in BLENDER_HOST
make.py look   skeleton-qb --moves run --dirs N,S,E     # finished frames as a picture to judge
make.py film   skeleton-qb,zombie-lineman               # turntables, every move as a GIF, black shapes
make.py pack   skeleton-qb                              # trimmed frames, four sheets and one JSON for the game
make.py repaint skeleton-qb --moves run --dirs N,S,E --style TARGET.png --model SHEET.png   # route 2, for comparison
"""

from __future__ import annotations

import argparse
import os
import re
import shlex
import subprocess
import sys
import time
from pathlib import Path

from monsterkit import choose

HERE = Path(__file__).resolve().parent
BUILD = HERE / "build"


def run(cmd):
    print("+", shlex.join(cmd)[:200], flush=True)
    subprocess.run(cmd, check=True)


def plain(name, usual=None):
    """A host or a folder on it, from the environment. It has to be a plain name, and stay below where it starts."""
    value = os.environ.get(name) or usual
    if value and (not re.fullmatch(r"[\w@/][\w@/.-]*", value) or ".." in Path(value).parts):
        sys.exit(f"{name}={value!r}: use letters, digits, dots, hyphens and slashes")
    return value


def sample(a):
    """Take the samples, on this machine or on the one in BLENDER_HOST."""
    host, blender = plain("BLENDER_HOST"), os.environ.get("BLENDER_BIN", "blender")
    out = BUILD / a.id / "facts"
    out.mkdir(parents=True, exist_ok=True)
    args = ["--moves", a.moves, "--dirs", a.dirs, "--sizes", a.sizes, "--zoom", str(a.zoom)]
    t = time.time()
    if host:
        sample_there(host, blender, a.id, out, args)
    else:
        script, settings = HERE / "render_blender.py", HERE / "settings" / f"{a.id}.json"
        start = [blender, "-b", "--factory-startup", "-P", str(script), "--", "--settings", str(settings)]
        run([*start, "--out", str(out), *args])
    print(f"sampled in {time.time() - t:.1f}s")


def sample_there(host, blender, cid, out, args):
    """Copy the tools to the Blender host, sample there, bring the results back."""
    there = plain("BLENDER_DIR", "mla-characters")
    tools, made = f"{there}/tools", f"{there}/tools-out/{cid}"  # nothing but ``made`` is ever deleted there
    run(["ssh", host, shlex.join(["mkdir", "-p", tools])])
    run(["rsync", "-a", "--exclude", "build", "--exclude", "__pycache__", f"{HERE}/", f"{host}:{tools}/"])
    start = [blender, "-b", "--factory-startup", "--python-exit-code", "9", "-P", f"{tools}/render_blender.py", "--"]
    steps = [
        ["rm", "-rf", "--", made],
        ["mkdir", "-p", "--", made],
        [*start, "--settings", f"{tools}/settings/{cid}.json", "--out", made, *args],
    ]
    cmd = " && ".join(shlex.join(step) for step in steps)
    print("+ ssh", host, cmd[:120], "...", flush=True)
    job = subprocess.run(["ssh", host, cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    lines = job.stdout.splitlines()
    good = [x for x in lines if x.startswith(("DONE", "TOTAL"))]
    print("\n".join(lines[-25:] if job.returncode else good))
    if job.returncode:
        sys.exit(f"Blender stopped with code {job.returncode}")
    run(["rsync", "-a", f"{host}:{made}/", f"{out}/"])


def look(a):
    from monsterkit import preview

    preview.poses(
        a.id,
        a.moves.split(","),
        None if a.dirs == "all" else a.dirs.split(","),
        [float(s) for s in a.sizes.split(",")],
        Path(a.out) if a.out else BUILD / a.id / "look.png",
        a.scale,
        a.back,
    )


def film(a):
    from monsterkit import film as camera

    camera.review(a.id, Path(a.out) if a.out else BUILD / "film")


def pack(a):
    from monsterkit import pack as packer

    packer.pack(a.id, Path(a.out) if a.out else packer.PUBLIC)


def repaint(a):
    from PIL import Image

    from monsterkit import repaint as painter

    def plain(path):
        im = Image.open(path).convert("RGBA")
        out = Image.new("RGB", im.size, (255, 255, 255))
        out.paste(im, (0, 0), im)
        return out

    for move in a.moves.split(","):
        painter.repaint_move(
            a.id,
            move,
            a.dirs.split(","),
            plain(a.style),
            plain(a.model),
            Path(a.out) if a.out else BUILD / a.id / "painted",
        )


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("cmd", choices=["sample", "look", "film", "pack", "repaint"])
    p.add_argument("id", help="name of the settings file; film takes several, with commas")
    p.add_argument("--moves", default="all")
    p.add_argument("--dirs", default="all")
    p.add_argument("--sizes", default="1")
    p.add_argument("--zoom", type=int, default=8)
    p.add_argument("--scale", type=int, default=6)
    p.add_argument("--out")
    p.add_argument("--back", default="grass")
    p.add_argument("--style", help="repaint: a picture in the wanted style")
    p.add_argument("--model", help="repaint: a painted model sheet of the character")
    a = p.parse_args()
    try:
        a.id = choose.monsters(a.id) if a.cmd == "film" else choose.monster(a.id)
    except ValueError as wrong:
        p.error(str(wrong))
    {"sample": sample, "look": look, "film": film, "pack": pack, "repaint": repaint}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
