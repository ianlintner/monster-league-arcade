#!/usr/bin/env python3
"""Makes monster sprites from a settings file.

make.py sample skeleton-qb --moves run --dirs N,S,E     # Blender, on the host in BLENDER_HOST
make.py look   skeleton-qb --moves run --dirs N,S,E     # finished frames as a picture to judge
make.py film   skeleton-qb,zombie-lineman               # turntables, every move as a GIF, black shapes
make.py pack   skeleton-qb                              # trimmed frames, four sheets and one JSON for the game
make.py repaint skeleton-qb --moves run --dirs N,S,E --style TARGET.png --model SHEET.png   # route 2, for comparison

Where a command takes moves, directions or sizes: names with commas between, or ``all``.
"""

from __future__ import annotations

import argparse
import os
import re
import shlex
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from monsterkit import choose, facts, moves, preview, view

HERE = Path(__file__).resolve().parent
BUILD = HERE / "build"


def run(cmd):
    print("+", shlex.join(cmd)[:200], flush=True)
    subprocess.run(cmd, check=True)


def blend(cmd):
    """Run Blender, here or through ssh. Tells what is done, and ends the whole command when Blender fails."""
    print("+", shlex.join(cmd)[:200], "...", flush=True)
    lines = []
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as job:
        for line in job.stdout:
            lines.append(line)
            if line.startswith(("DONE", "TOTAL")):
                print(line, end="", flush=True)
    if job.returncode:
        sys.exit("".join(lines[-25:]) + f"Blender failed with code {job.returncode}, the old samples stay")


def plain(name, usual=None):
    """A host or a folder on it, from the environment. It has to be a plain name, and stay below where it starts."""
    value = os.environ.get(name) or usual
    if value and (not re.fullmatch(r"[\w@/][\w@/.-]*", value) or ".." in Path(value).parts):
        sys.exit(f"{name}={value!r}: use letters, digits, dots, hyphens and slashes")
    return value


def render(tools, cid, out, args):
    """The Blender call. Without the exit code, which has to come first, a broken script would look like a success."""
    start = [os.environ.get("BLENDER_BIN", "blender"), "-b", "--factory-startup", "--python-exit-code", "9"]
    script = ["-P", f"{tools}/render_blender.py", "--", "--settings", f"{tools}/settings/{cid}.json"]
    return [*start, *script, "--out", str(out), *args]


def sample(a):
    """take samples with Blender, on this machine or on the one in BLENDER_HOST"""
    t, host, home = time.time(), plain("BLENDER_HOST"), BUILD / a.id / "facts"
    args = ["--moves", ",".join(a.moves), "--dirs", ",".join(a.dirs)]
    args += ["--sizes", ",".join(f"{s:g}" for s in a.sizes), "--zoom", str(a.zoom)]
    home.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD / a.id) as new:
        if host:
            sample_there(host, a.id, new, args)
        else:
            blend(render(HERE, a.id, new, args))
        files = [Path(new) / facts.file_of(a.id, move, size).name for size in a.sizes for move in a.moves]
        lacking = [f.name for f in files if not f.exists()]
        if lacking:
            sys.exit(f"Blender ended well but left no {', '.join(lacking)}")
        for f in files:
            f.replace(home / f.name)
    print(f"sampled in {time.time() - t:.1f}s")


def sample_there(host, cid, new, args):
    """Copy the tools to the Blender host, sample there, bring the results back."""
    there = plain("BLENDER_DIR", "mla-characters")
    tools, made = f"{there}/tools", f"{there}/tools-out/{cid}"  # nothing but ``made`` is ever deleted there
    run(["ssh", host, shlex.join(["mkdir", "-p", tools])])
    run(["rsync", "-a", "--exclude", "build", "--exclude", "__pycache__", f"{HERE}/", f"{host}:{tools}/"])
    steps = [["rm", "-rf", "--", made], ["mkdir", "-p", "--", made], render(tools, cid, made, args)]
    blend(["ssh", host, " && ".join(shlex.join(step) for step in steps)])
    run(["rsync", "-a", f"{host}:{made}/", f"{new}/"])


def look(a):
    """show finished frames as one picture"""
    out = Path(a.out) if a.out else BUILD / a.id / "look.png"
    preview.poses(a.id, a.moves, a.dirs, a.sizes, out, a.scale, a.back)


def film(a):
    """make a turntable and a GIF of every move, for one monster or several"""
    from monsterkit import film as camera

    camera.review(a.id, Path(a.out) if a.out else BUILD / "film")


def pack(a):
    """write the sheets and the JSON for the game"""
    from monsterkit import pack as packer

    packer.pack(a.id, Path(a.out) if a.out else packer.PUBLIC)


def repaint(a):
    """let an image model paint over the frames, for comparison"""
    from PIL import Image

    from monsterkit import repaint as painter

    def on_white(path):
        im = Image.open(path).convert("RGBA")
        out = Image.new("RGB", im.size, (255, 255, 255))
        out.paste(im, (0, 0), im)
        return out

    style, model = on_white(a.style), on_white(a.model)
    for move in a.moves:
        painter.repaint_move(a.id, move, a.dirs, style, model, Path(a.out) if a.out else BUILD / a.id / "painted")


OPTIONS = {
    "moves": {"default": "all", "help": "moves, with commas between, or all (the default)"},
    "dirs": {"default": "all", "help": "directions, from N to NW, or all (the default)"},
    "sizes": {"default": "1", "help": "drawn sizes, or all; the default is 1, the full size"},
    "zoom": {"type": int, "default": facts.ZOOM, "help": "samples per pixel, fewer for a quick look"},
    "scale": {"type": int, "default": 6, "help": "how much to enlarge"},
    "back": {"choices": ["grass", "white"], "default": "grass"},
    "out": {"help": "where the result goes"},
    "style": {"required": True, "help": "a picture in the wanted style"},
    "model": {"required": True, "help": "a painted model sheet of the character"},
}
COMMANDS = {
    sample: ["moves", "dirs", "sizes", "zoom"],
    look: ["moves", "dirs", "sizes", "scale", "back", "out"],
    film: ["out"],
    pack: ["out"],
    repaint: ["moves", "dirs", "style", "model", "out"],
}


def parse(words):
    """The command line as lists of known names. ``all`` is everything this monster has, in every command."""
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = p.add_subparsers(required=True, metavar="COMMAND")
    for command, options in COMMANDS.items():
        c = commands.add_parser(command.__name__, help=command.__doc__)
        c.add_argument("id", help="name of the settings file" + (", or several with commas" if command is film else ""))
        for name in options:
            c.add_argument(f"--{name}", **OPTIONS[name])
        c.set_defaults(run=command)
    a = p.parse_args(words)
    try:
        a.id = choose.monsters(a.id) if a.run is film else choose.monster(a.id)
        known = [preview.settings(cid) for cid in (a.id if a.run is film else [a.id])]
        if "moves" in a:
            a.moves = choose.some(a.moves, moves.names(known[0]), "moves")
        if "dirs" in a:
            a.dirs = choose.some(a.dirs, view.HEADINGS, "directions")
        if "sizes" in a:
            a.sizes = [float(size) for size in choose.some(a.sizes, view.SIZES, "sizes")]
    except ValueError as wrong:
        p.error(str(wrong))
    return a


def main():
    a = parse(sys.argv[1:])
    try:
        a.run(a)
    except facts.Stale as wrong:
        sys.exit(str(wrong))


if __name__ == "__main__":
    main()
