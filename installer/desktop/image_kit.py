"""Find a version-bound Imager kit only in a verified distribution or opt-in developer build."""

import json
import os
import sys
from pathlib import Path

from .images.prepare import RECIPE_NAME, Kit
from .images.recipe import Base, ImageError, require

ROOT = Path(__file__).parent
OS_FILE = "raspios-lite.json"


def packaging(server: str, expected: str, artifacts: Path, root: Path) -> Kit:
    """Verify the artifact from the image job again before freezing a native package."""
    recipe = artifacts / RECIPE_NAME
    checks = recipe.with_name(RECIPE_NAME + ".sha256")
    require(not checks.is_symlink() and checks.is_file() and checks.stat().st_size < 256)
    require(checks.read_text(encoding="ascii") == f"{expected}  {RECIPE_NAME}\n")
    base = Base(**json.loads((root / "deployment/image" / OS_FILE).read_bytes()))
    require(base.arch == "arm64")
    kit = Kit(base, recipe, expected, server, root / "frontend/public/icon.png")
    with kit.open():
        return kit


def available() -> bool:
    if getattr(sys, "frozen", False):
        return (ROOT / "bundle" / RECIPE_NAME).is_file()
    return bool(os.environ.get("OLP_SETUP_IMAGE_SHA256"))


def bundled(server: str) -> Kit:
    try:
        if not getattr(sys, "frozen", False):
            root = ROOT.resolve().parents[1]
            return packaging(
                server, os.environ.get("OLP_SETUP_IMAGE_SHA256", ""), root / "artifacts", root
            )
        directory = ROOT / "bundle"
        info = json.loads((ROOT / "licenses/build.json").read_bytes())
        base = Base(**json.loads((directory / OS_FILE).read_bytes()))
        require(base.arch == "arm64")
        require(info["serverSha256"] == server and info["osSha256"] == base.sha256)
        return Kit(
            base, directory / RECIPE_NAME, info["imageRecipeSha256"], server, directory / "icon.png"
        )
    except (OSError, ValueError, TypeError, KeyError) as exc:
        raise ImageError("imageRecipeError") from exc
