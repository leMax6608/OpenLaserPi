"""Verify the exact, tested server, desktop and offline files before a prerelease."""

import argparse
import hashlib
import importlib.util
import json
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / d) for d in ("backend", "scripts", "deployment/raspberry-pi")]
import offline  # noqa: E402
from openlaserpi.system import releases  # noqa: E402
from package_server import version  # noqa: E402
from setup_sources import notice_files  # noqa: E402

APPS = {
    "macos-26": "macos-arm64-unsigned.dmg",
    "macos-26-intel": "macos-x64-unsigned.dmg",
    "windows-2025": "windows-x64-unsigned.exe",
    "windows-11-arm": "windows-arm64-unsigned.exe",
    "ubuntu-24.04": "linux-x64-unsigned.tar.gz",
}
MAX_TOTAL = 960 * 1024**2
LINUX = ("ubuntu-24.04", "ubuntu-24.04-arm")
DISTROS = {"bookworm": "cp311", "trixie": "cp313"}
ARCHITECTURES = ("arm64", "amd64", "armhf")


def require(ok: object, reason: str) -> None:
    if not ok:
        raise ValueError(reason)


def digest(path: Path) -> str:
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def validate_version(v: str) -> None:
    require(re.fullmatch(releases.VERSION, v) and "-" in v, "Prereleases only")


def inventory(v: str) -> dict[str, str]:
    validate_version(v)
    desktop = f"OpenLaserPi-Setup-{v}-"
    result = {
        "setup-server": f"openlaserpi-{v}-server.tar.gz",
        "setup-sources": desktop + "third-party-sources.zip",
    }
    for runner, name in APPS.items():
        result["setup-" + runner] = desktop + name
    for distro, abi in DISTROS.items():
        for arch in ARCHITECTURES:
            result[f"wheels-{distro}-{arch}"] = f"openlaserpi-{v}-wheels-{distro}-{arch}-{abi}.zip"
    return result


def asset_limits(v: str) -> dict[str, int]:
    """One bounded inventory for assembly, publication and independent download checks."""
    limits = {"SHA256SUMS": 65536, "BUILD.json": 65536}
    for key, name in inventory(v).items():
        if key == "setup-server":
            cap = releases.MAX_DOWNLOAD
        elif key.startswith("wheels-"):
            cap = offline.MAX_PACK
        elif key == "setup-sources":
            cap = releases.MAX_ASSET
        else:
            require(key.removeprefix("setup-") in APPS, "Unknown desktop build")
            cap = releases.MAX_DESKTOP
        limits[name] = cap
        limits[name + ".sha256"] = 256
    return limits


def check_sizes(v: str, sizes: dict[str, int]) -> None:
    limits = asset_limits(v)
    require(sizes.keys() == limits.keys(), "Incomplete release inventory")
    for name, size in sizes.items():
        require(type(size) is int and 0 < size <= limits[name], f"Invalid size for {name}")
    require(sum(sizes.values()) <= MAX_TOTAL, "Release too large")


def checked_pair(folder: Path, name: str, limit: int = releases.MAX_ASSET) -> tuple[Path, str]:
    require(folder.is_dir() and not folder.is_symlink(), f"Missing artifact {folder.name}")
    path, checksum = folder / name, folder / (name + ".sha256")
    require(set(folder.iterdir()) == {path, checksum}, f"Unexpected inventory in {folder.name}")
    for item in (path, checksum):
        require(item.is_file() and not item.is_symlink(), f"Invalid file {item.name}")
    require(0 < path.stat().st_size <= limit, f"Unexpected size {name}")
    require(checksum.stat().st_size <= 256, "Invalid checksum length")
    sha = digest(path)
    require(checksum.read_bytes() == f"{sha}  {name}\n".encode("ascii"), f"Digest mismatch {name}")
    return path, sha


def verify_sources(path: Path) -> None:
    notice = ROOT / "installer/licenses"
    sources = json.loads((notice / "sources.json").read_bytes())
    hashes = {
        Path(urlsplit(record["url"]).path).name: record["sha256"] for record in sources.values()
    }
    hashes.update({p.name: digest(p) for p in notice_files()})
    with zipfile.ZipFile(path) as archive:
        require(sorted(archive.namelist()) == sorted(hashes), "Incomplete library sources")
        for item in archive.infolist():
            require(item.compress_type == zipfile.ZIP_STORED, "Expected stored sources")
            with archive.open(item) as f:
                require(
                    hashlib.file_digest(f, "sha256").hexdigest() == hashes[item.filename],
                    f"Source mismatch {item.filename}",
                )


def verify_server(path: Path, v: str, sha: str) -> None:
    with tempfile.TemporaryDirectory() as folder:
        copy = Path(folder)
        release = releases.Release(v, sha, path.stat().st_size)
        releases.validate_archive(path, release, copy)
        for name in (ROOT / "scripts/server-files.txt").read_text(encoding="ascii").splitlines():
            if name in {"frontend/dist/index.html", "frontend/dist/bundle.json"}:
                continue
            source = ROOT / name.replace("frontend/dist/", "frontend/public/", 1)
            require(digest(copy / name) == digest(source), f"Server source mismatch {name}")
        # Run the checkout's inventory logic against extracted files, without importing
        # code from the archive. This also covers the generated entry point and chunks.
        spec = importlib.util.spec_from_file_location(
            "packaging_check", ROOT / "scripts/package_server.py"
        )
        verifier = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(verifier)
        verifier.ROOT = copy.resolve()
        require(
            verifier.manifest().encode() == (copy / "SHA256SUMS").read_bytes(),
            "Unexpected server contents",
        )


def verify_wheels(path: Path, v: str, sha: str, distro: str, arch: str) -> None:
    info = {
        "version": v,
        "arch": arch,
        "release": distro,
        "python": DISTROS[distro],
        "lock": digest(offline.LOCK),
    }
    with tempfile.TemporaryDirectory() as folder:
        offline.verify(path, sha, Path(folder) / "wheels", info)


def prepare(incoming: Path, output: Path, sha: str, run_id: str) -> None:
    v = version()
    require(re.fullmatch(r"[a-f0-9]{40}", sha), "Invalid commit")
    require(re.fullmatch(r"[1-9][0-9]{0,18}", run_id), "Invalid run")
    names = inventory(v)
    limits = asset_limits(v)
    records = {key: checked_pair(incoming / key, name, limits[name]) for key, name in names.items()}
    server, expected = records["setup-server"]
    for runner in LINUX:
        _, other = checked_pair(incoming / ("server-" + runner), server.name, limits[server.name])
        require(expected == other, f"Server differs on {runner}")
    verify_server(server, v, expected)
    verify_sources(records["setup-sources"][0])
    for key, (path, fingerprint) in records.items():
        if key.startswith("wheels-"):
            _, distro, arch = key.split("-")
            verify_wheels(path, v, fingerprint, distro, arch)
    output.mkdir(parents=True, exist_ok=False)
    for path, fingerprint in records.values():
        dest = output / path.name
        shutil.copyfile(path, dest)
        require(digest(dest) == fingerprint, f"Copy mismatch {path.name}")
        (output / (path.name + ".sha256")).write_bytes(f"{fingerprint}  {path.name}\n".encode())
    metadata = {
        "commit": sha,
        "version": v,
        "workflow": f"{releases.SITE}/actions/runs/{run_id}",
        "channel": "prerelease",
        "setupSigned": False,
        "physicalControl": False,
        "hardwareTested": False,
        "sha256": {file.name: h for file, h in records.values()},
    }
    (output / "BUILD.json").write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n")
    summary = "".join(f"{digest(p)}  {p.name}\n" for p in sorted(output.iterdir()))
    (output / "SHA256SUMS").write_bytes(summary.encode("ascii"))
    check_sizes(v, {p.name: p.stat().st_size for p in output.iterdir()})
    print(f"Verified three server builds and {len(records)} distributions for {v}")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("incoming", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("commit")
    cli.add_argument("run_id")
    args = cli.parse_args()
    prepare(args.incoming, args.output, args.commit, args.run_id)
