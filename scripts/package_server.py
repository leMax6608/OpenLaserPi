"""Build a deterministic source + prebuilt SPA archive. Standard library only."""

import gzip
import hashlib
import io
import os
import re
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOLDERS = (
    "frontend/dist",
    "backend/openlaserpi",
    "backend/migrations",
    "profiles",
    "deployment/systemd",
    "deployment/raspberry-pi",
)
FILES = (
    "LICENSE",
    "NOTICE.md",
    "README.md",
    "SECURITY.md",
    "install.sh",
    "uninstall.sh",
    "deployment/requirements.txt",
    "scripts/package_server.py",
)


def version() -> str:
    source = (ROOT / "backend/openlaserpi/__init__.py").read_text()
    found = re.search(r'VERSION = "([0-9a-z.-]+)"', source)
    if not found:
        raise RuntimeError("Missing version")
    return found[1]


def paths() -> list[Path]:
    if not (ROOT / "frontend/dist/index.html").is_file():
        raise RuntimeError("Build frontend/dist before packaging")
    items = [ROOT / item for item in FILES]
    for folder in FOLDERS:
        for path in (ROOT / folder).rglob("*"):
            if path.is_symlink():
                raise RuntimeError(f"Unexpected symlink in {folder}")
            if not path.is_file() or any(
                p.startswith(".") or p == "__pycache__" for p in path.relative_to(ROOT).parts
            ):
                continue
            if folder == "backend/openlaserpi" and path.suffix not in (
                ".py",
                ".json",
                ".ttf",
                ".txt",
            ):
                continue
            if path.suffix in (".db", ".key", ".pem", ".log", ".sqlite", ".map"):
                raise RuntimeError("Unexpected local data in release")
            items.append(path)
    return sorted(items)


def manifest() -> str:
    return "".join(
        f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.relative_to(ROOT).as_posix()}\n"
        for p in paths()
    )


def package(output: Path) -> Path:
    output.mkdir(exist_ok=True, parents=True)
    name = f"openlaserpi-{version()}"
    artifact = output / (name + "-server.tar.gz")
    with (
        artifact.open("wb") as disk,
        gzip.GzipFile(filename="", mode="wb", mtime=0, fileobj=disk) as stream,
        tarfile.open(fileobj=stream, mode="w|") as archive,
    ):

        def add(key: str, data: bytes):
            info = tarfile.TarInfo(name + "/" + key)
            info.mtime = int(os.environ.get("SOURCE_DATE_EPOCH", "0"))
            info.mode = 0o755 if key.endswith(".sh") else 0o644
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))

        for path in paths():
            add(str(path.relative_to(ROOT).as_posix()), path.read_bytes())
        add("SHA256SUMS", manifest().encode())
    checksum = hashlib.sha256(artifact.read_bytes()).hexdigest()
    output.joinpath(artifact.name + ".sha256").write_text(f"{checksum}  {artifact.name}\n")
    return artifact


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", action="store_true")
    parser.add_argument("--version", action="store_true")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts")
    args = parser.parse_args()
    if args.manifest:
        print(manifest(), end="")
    elif args.version:
        print(version())
    else:
        print(package(args.output))
