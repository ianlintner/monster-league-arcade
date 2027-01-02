"""The command line: what it lets in, what it does to a remote machine, and when it has to fail.

``ssh``, ``rsync`` and ``blender`` are small stand-ins here, and the tools are a copy. The remote machine is a
folder, and what goes through ``ssh`` really runs there in a shell, so a badly quoted word would do its damage.
"""

import ast
import contextlib
import io
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import make  # noqa: E402
from monsterkit import moves, preview, view  # noqa: E402

NOT_IDS = ["../precious", "x; touch INJECTED; #", "$(touch INJECTED)", "a b", "", ".", "..", "-rf", "a/b", "a\nb", "ä"]
STAND_INS = {
    "ssh": """
        shift
        cd "$REMOTE" && exec bash -c "$*"
    """,
    "rsync": """
        while [ $# -gt 2 ]; do
          [ "$1" = --delete ] && touch "$REMOTE/DELETED-BY-RSYNC"
          shift
        done
        from="${1/#far:/$REMOTE/}"; to="${2/#far:/$REMOTE/}"
        mkdir -p "$to" && cp -r "$from." "$to"
    """,
    # Like the real one, it ends with 0 after a broken script, unless it was told another code before the script.
    "blender": """
        code=0
        while [ $# -gt 0 ] && [ "$1" != -P ]; do
          [ "$1" = --python-exit-code ] && code=$2
          shift
        done
        while [ $# -gt 0 ]; do
          [ "$1" = --out ] && out=$2
          [ "$1" = --moves ] && moves=$2
          shift
        done
        [ "$BLENDER" = breaks ] && echo "Traceback (most recent call last):" && exit "$code"
        [ "$BLENDER" = idles ] && exit 0
        for move in ${moves//,/ }; do echo new > "$out/$move@1.npz"; done
    """,
}
HERE_AND_THERE = ({}, {"BLENDER_HOST": "far"})


class Commands(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.top = Path(folder.name)
        self.remote, self.tools = self.top / "remote", self.top / "tools"
        shutil.copytree(TOOLS, self.tools, ignore=shutil.ignore_patterns("build", "docs", "tests", ".*", "__pycache__"))
        (self.top / "bin").mkdir()
        for name, text in STAND_INS.items():
            self.stand_in(name, text)
        self.keep = self.remote / "mla-characters" / "precious" / "keep.txt"
        self.keep.parent.mkdir(parents=True)
        self.keep.write_text("not yours")
        self.facts = self.tools / "build" / "skeleton-qb" / "facts"

    def stand_in(self, name, text):
        file = self.top / "bin" / name
        file.write_text("#!/bin/bash\n" + text)
        file.chmod(file.stat().st_mode | stat.S_IXUSR)
        return file

    def make(self, *words, **env):
        path = f"{self.top / 'bin'}:{os.environ['PATH']}"
        env = {"PATH": path, "REMOTE": str(self.remote), "PYTHONDONTWRITEBYTECODE": "1", **env}
        return subprocess.run(
            [sys.executable, str(self.tools / "make.py"), *words], env=env, cwd=self.top, capture_output=True, text=True
        )

    def files(self):
        return sorted(str(p.relative_to(self.top)) for p in self.top.rglob("*"))

    def test_a_shell_command_is_not_an_id(self):
        before, bad = self.files(), "x; touch INJECTED; #"
        for words in (
            ["sample", bad],
            ["look", bad],
            ["pack", bad, "--out", str(self.top / "out")],
            ["repaint", bad, "--style", "a.png", "--model", "b.png"],
            ["film", f"skeleton-qb,{bad}"],
        ):
            job = self.make(*words, BLENDER_HOST="far")
            self.assertNotEqual(job.returncode, 0, words)
            self.assertIn("letters, digits and hyphens", job.stderr, words)
        self.assertEqual(self.files(), before)

    def test_remote_words_are_quoted_and_only_the_output_folder_is_emptied(self):
        old = self.remote / "mla-characters" / "tools-out" / "skeleton-qb" / "old.npz"
        neighbour = self.remote / "mla-characters" / "tools-out" / "zombie-lineman" / "run@1.npz"
        for file in (old, neighbour):
            file.parent.mkdir(parents=True)
            file.write_text("x")
        odd = self.stand_in("blender; touch INJECTED", STAND_INS["blender"])
        job = self.make("sample", "skeleton-qb", "--moves", "run", BLENDER_HOST="far", BLENDER_BIN=str(odd))
        self.assertEqual(job.returncode, 0, job.stderr)
        self.assertEqual([p for p in self.files() if p.endswith("INJECTED")], ["bin/blender; touch INJECTED"])
        self.assertFalse(old.exists())
        self.assertTrue(self.keep.exists() and neighbour.exists())
        self.assertFalse((self.remote / "DELETED-BY-RSYNC").exists())

    def test_hosts_and_folders_with_odd_characters_are_refused(self):
        for name, value in (
            ("BLENDER_DIR", "x; touch INJECTED"),
            ("BLENDER_DIR", "../elsewhere"),
            ("BLENDER_DIR", "$(touch INJECTED)"),
            ("BLENDER_HOST", "-oProxyCommand=touch INJECTED"),
        ):
            job = self.make("sample", "skeleton-qb", "--moves", "run", **{"BLENDER_HOST": "far", name: value})
            self.assertNotEqual(job.returncode, 0, value)
            self.assertIn(name, job.stderr)
            self.assertFalse([p for p in self.files() if "INJECTED" in p or "elsewhere" in p])

    def test_new_samples_replace_the_old_ones(self):
        for where in HERE_AND_THERE:
            self.new_samples("--moves", "run,stance", **where)

    def test_a_move_or_size_given_twice_is_taken_once(self):
        for where in HERE_AND_THERE:
            self.new_samples("--moves", "run,run,stance", **where)
            self.new_samples("--moves", "run,stance", "--sizes", "1,1", **where)

    def new_samples(self, *words, **where):
        self.facts.mkdir(parents=True, exist_ok=True)
        for move in ("run", "dive"):
            (self.facts / f"{move}@1.npz").write_text("old")
        job = self.make("sample", "skeleton-qb", *words, **where)
        self.assertEqual(job.returncode, 0, job.stderr)
        found = {f.name: f.read_text().strip() for f in self.facts.iterdir()}
        self.assertEqual(found, {"run@1.npz": "new", "stance@1.npz": "new", "dive@1.npz": "old"})
        self.assertEqual([f.name for f in self.facts.parent.iterdir()], ["facts"])
        (self.facts / "stance@1.npz").unlink()

    def test_a_broken_or_empty_render_fails_and_keeps_the_old_samples(self):
        self.facts.mkdir(parents=True)
        (self.facts / "run@1.npz").write_text("old")
        for where in HERE_AND_THERE:
            for trouble, words in (("breaks", "Blender failed with code 9"), ("idles", "left no run@1.npz")):
                job = self.make("sample", "skeleton-qb", "--moves", "run", BLENDER=trouble, **where)
                self.assertNotEqual(job.returncode, 0, (where, trouble))
                self.assertIn(words, job.stderr)
                self.assertEqual((self.facts / "run@1.npz").read_text(), "old")

    def test_commands_that_need_samples_name_every_missing_one(self):
        pictures = ["--style", "make.py", "--model", "make.py"]
        for words in (["look", "skeleton-qb"], ["pack", "skeleton-qb"], ["film", "skeleton-qb"]):
            job = self.make(*words)
            self.assertNotEqual(job.returncode, 0, words)
            self.assertIn("stance@1.npz is missing", job.stderr)
            self.assertNotIn("Traceback", job.stderr)
        self.assertNotEqual(self.make("repaint", "skeleton-qb", *pictures).returncode, 0)


class Packages(unittest.TestCase):
    def test_every_outside_package_is_listed(self):
        """So that a fresh setup packs the same sheets as everybody else's."""
        brought = {"bpy", "mathutils", "OpenImageIO", "ai_sheet"}  # come with Blender, or with the painter
        used = set()
        for path in [*TOOLS.glob("*.py"), *(TOOLS / "monsterkit").glob("*.py")]:
            for node in ast.walk(ast.parse(path.read_text())):
                if isinstance(node, ast.Import):
                    used |= {name.name.split(".")[0] for name in node.names}
                elif isinstance(node, ast.ImportFrom) and not node.level:
                    used.add(node.module.split(".")[0])
        outside = used - set(sys.stdlib_module_names) - brought - {"monsterkit", "make"}
        listed = {re.split("[<>=~]", line)[0].lower() for line in (TOOLS / "requirements.txt").read_text().split()}
        self.assertEqual({{"PIL": "pillow"}.get(name, name.lower()) for name in outside} - listed, set())


class Words(unittest.TestCase):
    PAINT = ["--style", "a.png", "--model", "b.png"]
    COMMANDS = {"sample": [], "look": [], "repaint": PAINT}

    def refused(self, *words):
        said = io.StringIO()
        with contextlib.redirect_stderr(said), self.assertRaises(SystemExit) as end:
            make.parse(list(words))
        self.assertNotEqual(end.exception.code, 0)
        return said.getvalue()

    def test_only_letters_digits_and_hyphens_make_an_id(self):
        for bad in NOT_IDS:
            for command, more in {**self.COMMANDS, "pack": [], "film": []}.items():
                self.assertIn("letters, digits and hyphens", self.refused(command, *more, "--", bad), (command, bad))
            self.assertIn("letters, digits and hyphens", self.refused("film", "--", f"skeleton-qb,{bad}"), bad)

    def test_all_is_everything_in_every_command(self):
        for cid in ("skeleton-qb", "ghoul-runner"):
            for command, more in self.COMMANDS.items():
                for words in ([], ["--moves", "all", "--dirs", "all"]):
                    a = make.parse([command, cid, *more, *words])
                    self.assertEqual(a.moves, moves.names(preview.settings(cid)), command)
                    self.assertEqual(a.dirs, list(view.HEADINGS), command)
            for command in ("sample", "look"):
                self.assertEqual(make.parse([command, cid]).sizes, [1])
                self.assertEqual(make.parse([command, cid, "--sizes", "all"]).sizes, view.SIZES)

    def test_some_are_those(self):
        for command, more in self.COMMANDS.items():
            a = make.parse([command, "skeleton-qb", *more, "--moves", "run,dive", "--dirs", "N"])
            self.assertEqual((a.moves, a.dirs), (["run", "dive"], ["N"]))

    def test_a_name_given_twice_counts_once(self):
        a = make.parse(["sample", "skeleton-qb", "--moves", "run,dive,run", "--dirs", "N,N,S", "--sizes", "1,0.88,1"])
        self.assertEqual((a.moves, a.dirs, a.sizes), (["run", "dive"], ["N", "S"], [1, 0.88]))

    def test_unknown_words_are_refused(self):
        for command, more in self.COMMANDS.items():
            self.assertIn(
                "'jump' is not one of the moves", self.refused(command, "skeleton-qb", *more, "--moves", "jump")
            )
            self.assertIn("'UP' is not one of", self.refused(command, "skeleton-qb", *more, "--dirs", "N,UP"))
        self.assertIn("'2' is not one of the sizes", self.refused("sample", "skeleton-qb", "--sizes", "2"))
        self.assertIn("nobody", self.refused("pack", "nobody"))
        self.assertIn("nobody", self.refused("film", "skeleton-qb,nobody"))
        self.assertIn("style", self.refused("look", "style"))
        self.assertIn("--moves", self.refused("pack", "skeleton-qb", "--moves", "run"))

    def test_repaint_needs_both_pictures(self):
        self.assertIn("--model", self.refused("repaint", "skeleton-qb", "--style", "a.png"))
        self.assertIn("--style", self.refused("repaint", "skeleton-qb", "--model", "b.png"))


if __name__ == "__main__":
    unittest.main()
