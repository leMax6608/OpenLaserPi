"""Build a single-platform image for private offline transfer, without pushing to a registry."""

import argparse
import gzip
import hashlib
import json
import re
import secrets
import subprocess
import sys
import tempfile
from pathlib import Path

from package_server import ROOT, version

ARCHES = ("amd64", "arm64")
BUILD = """    image: openlaserpi:local
    build:
      context: .
      dockerfile: deployment/docker/Dockerfile
"""
TAG = re.compile(r"openlaserpi:[a-z0-9.-]{1,80}")


def compose(source: str, tag: str, arch: str) -> str:
    """Keep deployment hardening and the persistent volume identical to the native Compose file."""
    if arch not in ARCHES or not TAG.fullmatch(tag) or source.count(BUILD) != 1:
        raise ValueError("Check architecture, tag or the reviewed Compose template.")
    result = source.replace(
        BUILD, f"    image: {tag}\n    platform: linux/{arch}\n    pull_policy: never\n"
    )
    if any(field in result for field in ("build:", "$", "privileged:", "devices:", "env_file:")):
        raise ValueError("The offline file needs a standalone simulation configuration.")
    return result


def inspect(tag: str, arch: str) -> str:
    (image,) = json.loads(subprocess.check_output(["docker", "image", "inspect", tag]))
    config = image["Config"]
    image_id = image["Id"]
    if (
        image["Architecture"] != arch
        or image["Os"] != "linux"
        or not re.fullmatch("sha256:[a-f0-9]{64}", image_id)
        or config["User"] != "11073:11073"
        or config["Entrypoint"] != ["python", "-m", "openlaserpi.main"]
        or not config["Healthcheck"]["Test"]
        or tag not in image["RepoTags"]
    ):
        raise ValueError("Unexpected image architecture, identity or runtime configuration.")
    return image_id


def export(tag: str, dest: Path):
    with (
        dest.open("xb") as out,
        gzip.GzipFile(filename="", mode="wb", fileobj=out, compresslevel=2, mtime=0) as compressed,
    ):
        with subprocess.Popen(["docker", "image", "save", tag], stdout=subprocess.PIPE) as docker:
            assert docker.stdout is not None
            try:
                while data := docker.stdout.read(1024**2):
                    compressed.write(data)
            except BaseException:
                docker.terminate()
                raise
            if docker.wait():
                raise RuntimeError("Docker failed to save the image")


def manifest(folder: Path) -> str:
    rows = []
    for name in ("openlaserpi.tar.gz", "compose.yaml", "image.json"):
        file = folder / name
        if file.is_symlink() or not file.is_file() or file.stat().st_size == 0:
            raise ValueError("Incomplete package")
        with file.open("rb") as src:
            rows.append(hashlib.file_digest(src, "sha256").hexdigest() + "  " + name + "\n")
    return "".join(rows)


def build(output: Path, arch: str) -> str:
    if output.exists() or output.is_symlink():
        raise ValueError("Choose a new output directory")
    build_version = version()
    # Never retag an existing user image. This private name belongs to one export.
    tag = f"openlaserpi:{build_version}-{arch}-{secrets.token_hex(8)}"
    config = compose((ROOT / "docker-compose.yml").read_text(encoding="utf-8"), tag, arch)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        package = Path(tmp) / "transfer"
        package.mkdir(mode=0o700)
        subprocess.run(
            [
                "docker",
                "buildx",
                "build",
                "--load",
                "--platform",
                "linux/" + arch,
                "--provenance=false",
                "--file",
                "deployment/docker/Dockerfile",
                "--tag",
                tag,
                ".",
            ],
            cwd=ROOT,
            check=True,
        )
        try:
            image_id = inspect(tag, arch)
            (package / "compose.yaml").write_text(config, encoding="utf-8")
            metadata = {"version": build_version, "arch": arch, "tag": tag, "id": image_id}
            (package / "image.json").write_text(
                json.dumps(metadata, sort_keys=True, indent=2) + "\n", encoding="utf-8"
            )
            subprocess.run(
                [
                    "docker",
                    "compose",
                    "-p",
                    "openlaserpi",
                    "-f",
                    str(package / "compose.yaml"),
                    "config",
                    "--quiet",
                ],
                check=True,
            )
            export(tag, package / "openlaserpi.tar.gz")
            if inspect(tag, arch) != image_id:
                raise ValueError("The image changed during export")
        finally:
            subprocess.run(["docker", "image", "rm", "--no-prune", tag], check=True)
        hashes = manifest(package)
        (package / "SHA256SUMS").write_bytes(hashes.encode("ascii"))
        if output.exists() or output.is_symlink():
            raise ValueError("Output directory changed")
        package.rename(output)
        return hashlib.sha256(hashes.encode("ascii")).hexdigest()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arch", choices=ARCHES, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = build(args.output, args.arch)
        print(f"Keep this SHA-256 of SHA256SUMS separately: {result}")
        print(f"Offline container files prepared in {args.output}. No registry upload.")
    except (ValueError, RuntimeError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Container export failed: {error}")
