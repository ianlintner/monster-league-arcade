"""The command line: what it lets in, what it does to a remote machine, and when it has to fail.

``ssh``, ``rsync`` and ``blender`` are small stand-ins here. The remote machine is a folder, and what
goes through ``ssh`` really runs there in a shell, so a badly quoted word would do its damage.
"""

import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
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
    # Like the real one, it ends with 0 after a broken script, unless it was told another code before.
    "blender": """
        code=0
        while [ $# -gt 0 ]; do
          [ "$1" = --python-exit-code ] && code=$2
          shift
        done
        [ -n "$BLENDER_BREAKS" ] && echo "Traceback (most recent call last):" && exit "$code"
        exit 0
    """,
}


class Commands(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.top = Path(folder.name)
        self.remote = self.top / "remote"
        (self.top / "bin").mkdir()
        for name, text in STAND_INS.items():
            self.stand_in(name, text)
        self.keep = self.remote / "mla-characters" / "precious" / "keep.txt"
        self.keep.parent.mkdir(parents=True)
        self.keep.write_text("not yours")

    def stand_in(self, name, text):
        file = self.top / "bin" / name
        file.write_text("#!/bin/bash\n" + text)
        file.chmod(file.stat().st_mode | stat.S_IXUSR)
        return file

    def make(self, *words, **env):
        env = {"PATH": f"{self.top / 'bin'}:{os.environ['PATH']}", "REMOTE": str(self.remote), **env}
        return subprocess.run(
            [sys.executable, str(TOOLS / "make.py"), *words], env=env, cwd=self.top, capture_output=True, text=True
        )

    def files(self):
        return sorted(str(p.relative_to(self.top)) for p in self.top.rglob("*"))

    def test_only_letters_digits_and_hyphens_make_an_id(self):
        painting = ["--style", "a.png", "--model", "b.png"]
        before = self.files()
        for bad in NOT_IDS:
            for words in (
                ["sample", bad],
                ["look", bad],
                ["pack", bad, "--out", str(self.top / "out")],
                ["repaint", bad, *painting],
                ["film", bad],
                ["film", f"skeleton-qb,{bad}"],
            ):
                if words[1] == "-rf":
                    words = [words[0], *words[2:], "--", "-rf"]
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
        odd = self.stand_in("blender; touch INJECTED", 'echo "$@" > "$REMOTE/words"')
        self.make("sample", "skeleton-qb", "--moves", "run", BLENDER_HOST="far", BLENDER_BIN=str(odd))
        self.assertTrue((self.remote / "words").exists(), "the odd name was not taken as one word")
        self.assertEqual([p for p in self.files() if "INJECTED" in p and p != "bin/blender; touch INJECTED"], [])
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
            before = self.files()
            job = self.make("sample", "skeleton-qb", "--moves", "run", **{"BLENDER_HOST": "far", name: value})
            self.assertNotEqual(job.returncode, 0, value)
            self.assertIn(name, job.stderr)
            self.assertEqual(self.files(), before)


if __name__ == "__main__":
    unittest.main()
