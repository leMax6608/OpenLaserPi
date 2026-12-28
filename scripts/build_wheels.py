"""Build a version-specific wheel set in a clean Debian container."""

import argparse
import hashlib
import json
import subprocess
import sys
import tomllib
import urllib.request
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "deployment/raspberry-pi"))
import offline  # noqa: E402


def pip(*args):
    subprocess.run(
        [sys.executable, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check", *args],
        check=True,
    )


def fetch(work: Path):
    target = offline.target()
    print("Downloading verified dependencies", target, flush=True)
    wheels = work / "wheels"
    wheels.mkdir()
    lines = offline.LOCK.read_text().replace("\\\n", "").splitlines()
    if target["arch"] == "armhf":
        pip(
            "install",
            "--require-hashes",
            "--only-binary=:all:",
            "-r",
            "deployment/offline/build.txt",
        )
        packages = tomllib.loads((ROOT / "uv.lock").read_text())["package"]
        sources = work / "sources"
        sources.mkdir()
        for name in sorted(offline.REBUILT):
            version, hashes = offline.requirements()[name]
            (ref,) = (p for p in packages if p["name"] == name and p["version"] == version)
            src = ref["sdist"]
            sha = src["hash"].removeprefix("sha256:")
            url = urlsplit(src["url"])
            offline.require(
                url.scheme == "https"
                and url.netloc == "files.pythonhosted.org"
                and sha in hashes
                and src["size"] < 100 * 1024**2,
                "Source differs from deployment lock",
            )
            copy = sources / f"{name}-{version}.tar.gz"
            with (
                urllib.request.urlopen(src["url"], timeout=90) as response,
                copy.open("xb") as file,
            ):
                while block := response.read(256 * 1024):
                    offline.require(file.tell() + len(block) <= src["size"], "Oversize source")
                    file.write(block)
            with copy.open("rb") as stream:
                offline.require(
                    hashlib.file_digest(stream, "sha256").hexdigest() == sha, "Bad source"
                )
            lines = [line for line in lines if not line.startswith(name + "==")]
    pending = work / "downloads.txt"
    pending.write_text("\n".join(lines) + "\n")
    pip(
        "download",
        "--dest",
        str(wheels),
        "--require-hashes",
        "--only-binary=:all:",
        "--no-deps",
        "-r",
        str(pending),
    )


def package(work: Path, output: Path):
    target = offline.target()
    wheels = work / "wheels"
    sources = work / "sources"
    for src in sorted(sources.glob("*.tar.gz")):
        pip(
            "wheel",
            "--no-build-isolation",
            "--no-deps",
            "--no-index",
            "--wheel-dir",
            str(wheels),
            str(src),
        )
    files = sorted(wheels.glob("*.whl"))
    hashes = {}
    for w in files:
        with w.open("rb") as stream:
            hashes[w.name] = hashlib.file_digest(stream, "sha256").hexdigest()
    offline.inspect_wheels(hashes, target["arch"])
    name = "openlaserpi-{version}-wheels-{release}-{arch}-{python}.zip".format(**target)
    dest = output / name
    with zipfile.ZipFile(dest, "x", compression=zipfile.ZIP_STORED) as z:
        z.writestr(zipfile.ZipInfo("openlaserpi.json"), json.dumps(target, sort_keys=True))
        for wheel in files:
            z.writestr(zipfile.ZipInfo(wheel.name), wheel.read_bytes())
    with dest.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()
    (output / (name + ".sha256")).write_text(f"{checksum}  {name}\n")
    print(f"Prepared {len(files)} wheels for {name}.")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("work", type=Path)
    cli.add_argument("--out", type=Path)
    args = cli.parse_args()
    if args.out:
        package(args.work, args.out)
    else:
        fetch(args.work)
