"""Make a tiny non-bootable catalog fixture for quick GUI compatibility checks."""

import hashlib
import json
import lzma
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "installer")]
from desktop.images import prepare  # noqa: E402


def sample(folder: Path) -> None:
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    base = prepare.Base(**json.loads((ROOT / "deployment/image/raspios-lite.json").read_bytes()))
    raw = bytes(8192)
    compressed = lzma.compress(raw)
    image = folder / prepare.IMAGE_NAME
    image.write_bytes(compressed)
    info = prepare.manifest(
        image,
        base,
        len(raw),
        hashlib.sha256(raw).hexdigest(),
        len(compressed),
        hashlib.sha256(compressed).hexdigest(),
    )
    (folder / prepare.MANIFEST_NAME).write_text(json.dumps(info))
    shutil.copyfile(ROOT / "frontend/public/icon.png", folder / prepare.ICON_NAME)


if __name__ == "__main__":
    sample(Path(sys.argv[1]))
