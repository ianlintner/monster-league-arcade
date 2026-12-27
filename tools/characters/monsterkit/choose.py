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


def some(text, everything, what):
    """Some of a list, with commas between, or ``all`` of it. A name given twice counts once."""
    known = [str(one) for one in everything]
    names = known if text == "all" else text.split(",")
    for name in names:
        if name not in known:
            raise ValueError(f"{name!r} is not one of the {what}: all, {', '.join(known)}")
    return list(dict.fromkeys(names))
