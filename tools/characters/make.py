#!/usr/bin/env python3
"""Makes monster sprites from a settings file.

  make.py guide  skeleton-qb                              # the open pose from eight sides
  make.py sample skeleton-qb --moves run --dirs N,S,E     # Blender, on the host in BLENDER_HOST
  make.py look   skeleton-qb --moves run --dirs N,S,E     # finished frames as a picture to judge
"""

from __future__ import annotations

import argparse
import os
import shlex
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
BUILD = HERE / "build"


def run(cmd):
    print("+", " ".join(cmd)[:200], flush=True)
    subprocess.run(cmd, check=True)


def sample(a):
    """Copy the tools to the Blender host, sample the poses there, bring the results back."""
    host, blender = os.environ.get("BLENDER_HOST"), os.environ.get("BLENDER_BIN", "blender")
    out = BUILD / a.id / ("guide" if a.cmd == "guide" else "facts")
    out.mkdir(parents=True, exist_ok=True)
    args = ["--moves", a.moves, "--dirs", a.dirs, "--sizes", a.sizes, "--zoom", str(a.zoom)]
    args += ["--guide"] if a.cmd == "guide" else []
    t = time.time()
    if not host:
        run([blender, "-b", "--factory-startup", "-P", str(HERE / "render_blender.py"), "--",
             "--settings", str(HERE / "settings" / f"{a.id}.json"), "--out", str(out), *args])
        return
    there = os.environ.get("BLENDER_DIR", "mla-characters") + "/tools"
    run(["ssh", host, f"mkdir -p {there} {there}-out/{a.id}"])
    run(["rsync", "-a", "--delete", "--exclude", "build", "--exclude", "__pycache__", f"{HERE}/", f"{host}:{there}/"])
    inner = " ".join(shlex.quote(x) for x in args)
    cmd = (f"cd {there} && rm -rf ../tools-out/{a.id} && mkdir -p ../tools-out/{a.id} && {blender} -b --factory-startup "
           f"--python-exit-code 9 -P render_blender.py -- --settings settings/{a.id}.json --out ../tools-out/{a.id} {inner}")
    print("+ ssh", host, cmd[:120], "...", flush=True)
    job = subprocess.run(["ssh", host, cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    lines = job.stdout.splitlines()
    print("\n".join(x for x in lines if x.startswith(("DONE", "TOTAL"))) if job.returncode == 0 else "\n".join(lines[-25:]))
    if job.returncode:
        sys.exit(f"Blender stopped with code {job.returncode}")
    run(["rsync", "-a", f"{host}:{there}-out/{a.id}/", f"{out}/"])
    print(f"sampled in {time.time() - t:.1f}s")


def look(a):
    from monsterkit import preview

    preview.poses(a.id, a.moves.split(","), None if a.dirs == "all" else a.dirs.split(","), [float(s) for s in a.sizes.split(",")],
                  Path(a.out) if a.out else BUILD / a.id / "look.png", a.scale, a.back)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("cmd", choices=["guide", "sample", "look"])
    p.add_argument("id")
    p.add_argument("--moves", default="all")
    p.add_argument("--dirs", default="all")
    p.add_argument("--sizes", default="1")
    p.add_argument("--zoom", type=int, default=8)
    p.add_argument("--scale", type=int, default=6)
    p.add_argument("--out")
    p.add_argument("--back", default="grass")
    a = p.parse_args()
    {"guide": sample, "sample": sample, "look": look}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
