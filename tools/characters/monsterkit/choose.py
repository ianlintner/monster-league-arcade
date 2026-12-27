"""What may stand on the command line."""

from __future__ import annotations

import re


def monster(text):
    """A monster's ID. It becomes part of file names and of remote commands, so nothing else gets through."""
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*", text):
        raise ValueError(f"{text!r} is not the ID of a monster: use letters, digits and hyphens")
    return text


def monsters(text):
    """Several IDs with commas between."""
    return [monster(one) for one in text.split(",")]
