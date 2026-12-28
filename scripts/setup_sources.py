"""Assemble the unmodified dependency sources distributed alongside desktop builds."""

import hashlib
import json
import subprocess
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse

from package_server import ROOT, version

LICENSES = ROOT / "installer" / "licenses"
MANIFEST = LICENSES / "sources.json"
CACHE = ROOT / ".tmp" / "sources"
NOTICES = ("GPL-3.0-only.txt", "LGPL-3.0-only.txt", "README.md", "sources.json")


def notice_files() -> list[Path]:
    result = [LICENSES / name for name in NOTICES]
    for path in result:
        if not path.is_file() or path.is_symlink() or path.resolve() != path:
            raise ValueError(f"Missing or linked notice {path.name}")
    return result


def digest(file: Path) -> str:
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def source(entry: dict[str, str]) -> Path:
    url = entry["url"]
    info = urlparse(url)
    if info.scheme != "https" or info.netloc not in ("download.qt.io", "files.pythonhosted.org"):
        raise ValueError("Unexpected source host")
    dest = CACHE / Path(info.path).name
    if not dest.is_file() or digest(dest) != entry["sha256"]:
        subprocess.run(
            [
                "curl",
                "--proto",
                "=https",
                "--proto-redir",
                "=https",
                "--retry",
                "3",
                "--retry-all-errors",
                "--fail",
                "--silent",
                "--show-error",
                "--location",
                "--max-time",
                "300",
                "--output",
                str(dest),
                url,
            ],
            check=True,
        )
    if digest(dest) != entry["sha256"]:
        raise ValueError(f"Unverified dependency source {dest.name}")
    print("Verified", dest.name, flush=True)
    return dest


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    entries = json.loads(MANIFEST.read_bytes())
    with ThreadPoolExecutor(max_workers=4) as worker:
        files = list(worker.map(source, entries.values()))
    dest = ROOT / "artifacts" / ("OpenLaserPi-Setup-" + version() + "-third-party-sources.zip")
    dest.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(dest, "w") as archive:
        for path in sorted([*files, *notice_files()]):
            if path.is_file():
                info = zipfile.ZipInfo(path.name)
                with path.open("rb") as src, archive.open(info, "w") as out:
                    while block := src.read(262144):
                        out.write(block)
    dest.with_suffix(".zip.sha256").write_text(f"{digest(dest)}  {dest.name}\n")
    print(dest)


if __name__ == "__main__":
    main()
