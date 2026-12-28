"""Compressed disposable data, never a bootable image."""

import hashlib
import io
import json
import lzma
from dataclasses import replace
from pathlib import Path

from desktop.images import prepare
from desktop.images.recipe import BLOCK, Base, Build, encode

PROJECT = Path(__file__).resolve().parents[2]


def digest(b):
    return hashlib.sha256(b).hexdigest()


def make_kit(folder):
    """Include new space, an unchanged block, a changed byte and a partial last block."""
    before = b"A" * BLOCK + b"B" * BLOCK + b"private-base-tail"
    after = before[:123] + b"C" + before[124:] + bytes(BLOCK * 2) + b"first boot seed"
    raw = folder / "system.img"
    raw.write_bytes(before)
    file = folder / "system.img.xz"
    data = lzma.compress(before, preset=1)
    file.write_bytes(data)
    original = Base(**json.loads((PROJECT / "deployment/image/raspios-lite.json").read_bytes()))
    base = replace(
        original,
        size=len(data),
        sha256=digest(data),
        extract_size=len(before),
        extract_sha256=digest(before),
    )
    server = digest(b"server")
    plan = Build(base, server, digest(b"wheels"), len(after), digest(after))
    recipe = folder / "kit.olpi"
    with recipe.open("xb") as target:
        encode(plan, io.BytesIO(before), io.BytesIO(after), target)
    return (
        prepare.Kit(
            base, recipe, digest(recipe.read_bytes()), server, PROJECT / "frontend/public/icon.png"
        ),
        file,
        after,
    )
