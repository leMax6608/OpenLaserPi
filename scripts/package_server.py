"""Assemble the server from its reviewed inventory and Vite's output manifest."""

import argparse
import gzip
import hashlib
import io
import json
import os
import re
import subprocess
import tarfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INVENTORY = "scripts/server-files.txt"
WEB = "frontend/dist/"
ASSET = re.compile(r"assets/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8}\.(js|mjs|css|woff2)")
INCLUDE = re.compile(
    r"(?:"
    r"backend/openlaserpi/(?:[a-z][a-z0-9_]*/)*[a-z_][a-z0-9_]*\.py|"
    r"backend/openlaserpi/projects/fonts/(?:outline\.ttf|OFL\.txt)|"
    r"backend/migrations/\d{3}-[a-z-]+\.sql|"
    r"profiles/(?:machines|materials|plugins|references)/[a-z0-9_-]+\.json|"
    r"docs/[a-zA-Z0-9./_-]+\.(?:md|schema\.json|png)|"
    r"examples/(?:compass\.openlaserpi\.json|monitor\.py|outline\.gcode|polyline\.csv|summit\.svg|harbor\.svg)|"
    r"frontend/public/[a-zA-Z0-9_-]+\.(?:webmanifest|png|svg|html|js|txt)"
    r")"
)
FILES = {
    "AGENTS.md",
    "LICENSE",
    "uv.lock",
    "frontend/pnpm-lock.yaml",
    "frontend/public/third-party.txt",
    "frontend/public/mark.svg",
    "installer/licenses/README.md",
    "installer/licenses/GPL-3.0-only.txt",
    "installer/licenses/LGPL-3.0-only.txt",
    "installer/licenses/sources.json",
    "NOTICE.md",
    "README.md",
    "SECURITY.md",
    "SUPPORT.md",
    "ROADMAP.md",
    "CONTRIBUTING.md",
    "CODE_OF_CONDUCT.md",
    "CHANGELOG.md",
    "assets/branding/header.svg",
    "plugins/README.md",
    "install.sh",
    "uninstall.sh",
    "deployment/requirements.txt",
    "deployment/offline/build.txt",
    "deployment/systemd/openlaserpi.service",
    "deployment/nginx/openlaserpi.conf",
    "deployment/raspberry-pi/maintenance.sh",
    "deployment/raspberry-pi/network.sh",
    "deployment/raspberry-pi/network.py",
    "deployment/raspberry-pi/apply_update.py",
    "deployment/raspberry-pi/usb_setup.py",
    "deployment/raspberry-pi/checkpoint.py",
    "deployment/raspberry-pi/offline.py",
    "deployment/raspberry-pi/runtime.sh",
    "scripts/package_server.py",
    INVENTORY,
    WEB + "index.html",
    WEB + "bundle.json",
}


def version() -> str:
    source = checked("backend/openlaserpi/__init__.py").read_text(encoding="utf-8")
    found = re.search(r'VERSION = "([0-9a-z.-]+)"', source)
    if not found:
        raise RuntimeError("Missing version")
    return found[1]


def inventory(check: bool) -> None:
    """Development-only. The target host has no Git requirement."""
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT, text=True)
    names = set(FILES)
    for path in tracked.split("\0"):
        if INCLUDE.fullmatch(path):
            names.add(path.replace("frontend/public/", WEB, 1))
        elif path.startswith(("backend/", "profiles/", "frontend/public/")):
            raise SystemExit(f"Review new runtime path in scripts/package_server.py: {path}")
    content = "".join(name + "\n" for name in sorted(names))
    target = ROOT / INVENTORY
    if check:
        if not target.is_file() or target.read_text(encoding="ascii") != content:
            raise SystemExit("Run make inventory after staging reviewed runtime and guide files")
    else:
        target.write_text(content, encoding="ascii", newline="\n")
    print(f"{len(names)} server paths {'verified' if check else 'written'}")


def checked(name: str) -> Path:
    if (
        not re.fullmatch(r"[a-zA-Z0-9_+./-]{1,250}", name)
        or ".." in name
        or any(not part or part.startswith(".") for part in name.split("/"))
    ):
        raise RuntimeError("Invalid server path")
    path = ROOT / name
    if path.resolve() != path or not path.is_file() or path.stat().st_nlink != 1:
        raise RuntimeError(f"Missing file or unexpected link: {name}")
    if path.stat().st_size > 16 * 1024**2:
        raise RuntimeError(f"Server file too large: {name}")
    return path


def compressed(name: str) -> str | None:
    """Only add a single metadata-free gzip stream matching a reviewed web asset."""
    if not name.endswith((".js", ".css", ".mjs")):
        return None
    sibling = WEB + name + ".gz"
    if not (ROOT / sibling).exists():
        return None
    source = checked(WEB + name).read_bytes()
    body = checked(sibling).read_bytes()
    decoder = zlib.decompressobj(wbits=31)
    try:
        raw = decoder.decompress(body, len(source) + 1)
    except zlib.error as exc:
        raise RuntimeError("Invalid compressed asset") from exc
    if (
        len(body) >= len(source)
        or body[:8] != b"\x1f\x8b\x08\0\0\0\0\0"
        or not decoder.eof
        or decoder.unused_data
        or raw != source
    ):
        raise RuntimeError("Unexpected compressed asset")
    return sibling


def paths() -> list[Path]:
    if not (ROOT / WEB / "bundle.json").is_file():
        raise RuntimeError("Build frontend/dist before packaging")
    items = set(checked(INVENTORY).read_text(encoding="ascii").splitlines())
    if not FILES <= items:
        raise RuntimeError("Incomplete server inventory")
    for item in items - FILES:
        if not INCLUDE.fullmatch(item.replace(WEB, "frontend/public/", 1)):
            raise RuntimeError(f"Unrecognized server item: {item}")
    entries = json.loads(checked(WEB + "bundle.json").read_text(encoding="utf-8"))
    if not entries.get("index.html", {}).get("isEntry"):
        raise RuntimeError("Missing web application entry")
    for entry in entries.values():
        for name in (entry["file"], *entry.get("assets", []), *entry.get("css", [])):
            if not ASSET.fullmatch(name):
                raise RuntimeError("Unexpected web asset")
            if WEB + name not in items:
                items.add(WEB + name)
                if sibling := compressed(name):
                    items.add(sibling)
    return [checked(name) for name in sorted(items)]


def manifest() -> str:
    result = []
    for path in paths():
        with path.open("rb") as stream:
            checksum = hashlib.file_digest(stream, "sha256").hexdigest()
        result.append(f"{checksum}  {path.relative_to(ROOT).as_posix()}\n")
    return "".join(result)


def package(output: Path) -> Path:
    output.mkdir(exist_ok=True, parents=True)
    name = f"openlaserpi-{version()}"
    artifact = output / (name + "-server.tar.gz")
    contents = paths()
    sums = []
    epoch = int(os.environ.get("SOURCE_DATE_EPOCH", "0"))
    with (
        artifact.open("wb") as disk,
        gzip.GzipFile(filename="", mode="wb", mtime=0, fileobj=disk) as stream,
        tarfile.open(fileobj=stream, mode="w|") as archive,
    ):

        def add(key: str, data: bytes):
            info = tarfile.TarInfo(name + "/" + key)
            info.mtime = epoch
            info.mode = 0o755 if key.endswith(".sh") else 0o644
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))

        for path in contents:
            key = path.relative_to(ROOT).as_posix()
            body = path.read_bytes()
            sums.append(f"{hashlib.sha256(body).hexdigest()}  {key}\n")
            add(key, body)
        add("SHA256SUMS", "".join(sums).encode("ascii"))
    with artifact.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()
    output.joinpath(artifact.name + ".sha256").write_text(
        f"{checksum}  {artifact.name}\n", encoding="ascii", newline="\n"
    )
    return artifact


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--manifest", action="store_true")
    mode.add_argument("--verify", action="store_true")
    mode.add_argument("--inventory", action="store_true")
    mode.add_argument("--check-inventory", action="store_true")
    mode.add_argument("--version", action="store_true")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts")
    args = parser.parse_args()
    if args.manifest:
        print(manifest(), end="")
    elif args.inventory or args.check_inventory:
        inventory(args.check_inventory)
    elif args.verify:
        if checked("SHA256SUMS").read_bytes() != manifest().encode("ascii"):
            raise SystemExit("Server manifest does not match all required files")
    elif args.version:
        print(version())
    else:
        print(package(args.output))
