"""Verify an offline CPython wheel pack before use by the native installer."""

import argparse
import hashlib
import json
import os
import platform
import re
import stat
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCK = ROOT / "deployment/requirements.txt"
REBUILT = frozenset({"cffi", "pillow", "psutil"})
MAX_PACK = 96 * 1024**2
WHEEL = re.compile(r"([a-zA-Z0-9_]+)-([0-9.]+)-[a-z0-9.]+-[a-z0-9.]+-([a-zA-Z0-9_.]+)\.whl")


def require(ok: object, reason: str) -> None:
    if not ok:
        raise ValueError(reason)


def target() -> dict[str, str]:
    arch = subprocess.check_output(["/usr/bin/dpkg", "--print-architecture"], text=True).strip()
    release = platform.freedesktop_os_release().get("VERSION_CODENAME", "")
    require(arch in ("amd64", "arm64", "armhf"), "Unsupported architecture")
    if arch == "armhf":
        require(platform.machine() in ("armv7l", "armv8l", "aarch64"), "ARMv7 or newer required")
    require(
        release in ("bookworm", "trixie") or (release == "noble" and arch != "armhf"),
        "Expected Debian 12 or 13 family, or 64-bit Ubuntu 24.04",
    )
    require(sys.implementation.name == "cpython", "Expected CPython")
    source = (ROOT / "backend/openlaserpi/__init__.py").read_text(encoding="utf-8")
    version = re.search(r'VERSION = "([0-9a-z.-]+)"', source)
    if not version:
        raise ValueError("Missing version")
    return {
        "version": version[1],
        "arch": arch,
        "release": release,
        "python": f"cp{sys.version_info.major}{sys.version_info.minor}",
        "lock": hashlib.sha256(LOCK.read_bytes()).hexdigest(),
    }


def requirements() -> dict[str, tuple[str, set[str]]]:
    entries = {}
    for line in LOCK.read_text(encoding="ascii").replace("\\\n", "").splitlines():
        if line.strip():
            pin = re.match(r"^([a-z0-9-]+)==([a-z0-9.]+)\s", line)
            if not pin:
                raise ValueError("Unexpected deployment lock entry")
            hashes = set(re.findall(r"--hash=sha256:([a-f0-9]{64})", line))
            require(hashes and pin[1] not in entries, "Invalid dependency lock")
            entries[pin[1]] = (pin[2], hashes)
    return entries


def inspect_wheels(files: dict[str, str], arch: str) -> str:
    pins = requirements()
    checked = []
    for name, digest in sorted(files.items()):
        wheel = WHEEL.fullmatch(name)
        if not wheel or ".." in name:
            raise ValueError("Invalid wheel filename")
        key = wheel[1].lower().replace("_", "-")
        require(key in pins, "Unknown or duplicate dependency")
        version, hashes = pins.pop(key)
        require(wheel[2] == version, "Incorrect version")
        if arch == "armhf" and key in REBUILT:
            require(wheel[3] == "linux_armv7l", "Unexpected ARM build")
        else:
            require(digest in hashes, "Wheel differs from the deployment lock")
        checked.append(f"{key}=={version} --hash=sha256:{digest}\n")
    require(not pins, "Missing wheels")
    return "".join(checked)


def verify(archive: Path, expected: str, dest: Path, platform_id: dict[str, str]) -> None:
    """Only parse an authenticated copy. Never follow links or extract archive paths."""
    require(re.fullmatch(r"[a-f0-9]{64}", expected), "Expected a SHA-256 from the release")
    fd = os.open(archive, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as source, tempfile.TemporaryFile() as private:
        info = os.fstat(source.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_size <= MAX_PACK, "Invalid pack")
        checksum = hashlib.sha256()
        while block := source.read(131072):
            require(private.tell() + len(block) <= MAX_PACK, "Oversize pack")
            private.write(block)
            checksum.update(block)
        require(checksum.hexdigest() == expected, "Pack digest mismatch")
        with zipfile.ZipFile(private) as z:
            members = z.infolist()
            require(1 < len(members) <= 100, "Unexpected file count")
            require(
                sum(item.file_size for item in members) <= MAX_PACK
                and all(item.compress_type == zipfile.ZIP_STORED for item in members)
                and len(set(z.namelist())) == len(members)
                and "openlaserpi.json" in z.namelist(),
                "Invalid pack contents",
            )
            require(z.getinfo("openlaserpi.json").file_size < 4096, "Invalid pack header")
            require(json.loads(z.read("openlaserpi.json")) == platform_id, "Wrong platform or lock")
            files = {}
            dest.mkdir(mode=0o700, exist_ok=False)
            for item in members:
                if item.filename == "openlaserpi.json":
                    continue
                require(WHEEL.fullmatch(item.filename), "Invalid wheel filename")
                digest = hashlib.sha256()
                with z.open(item) as src, (dest / item.filename).open("xb") as out:
                    while block := src.read(131072):
                        out.write(block)
                        digest.update(block)
                files[item.filename] = digest.hexdigest()
            verified = inspect_wheels(files, platform_id["arch"])
            (dest / "requirements.txt").write_text(verified, encoding="ascii")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("digest")
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    try:
        verify(args.archive, args.digest, args.dest, target())
    except (OSError, ValueError, zipfile.BadZipFile, RuntimeError) as exc:
        raise SystemExit(f"Cannot use offline dependencies: {exc}") from None
    print("Verified offline dependencies for this host and release.")
