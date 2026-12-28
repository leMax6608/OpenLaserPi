"""Download an entire public preview and compare it to a trusted release checkout.

No credentials, installation, binary execution, or writes to GitHub. Requires
a new local destination and the independent release commit and workflow ID.
"""

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import release_files as gate  # noqa: E402
from publish_preview import candidates, check_remote  # noqa: E402
from release_files import digest, inventory, releases, require, version  # noqa: E402

MAX_ASSET = 96 * 1024**2
MAX_TOTAL = 960 * 1024**2


def remote_inventory(row: dict, sha: str, v: str) -> dict[str, tuple[int, str]]:
    names = set(inventory(v).values())
    permitted = names | {f + ".sha256" for f in names} | {"SHA256SUMS", "BUILD.json"}
    tag = "v" + v
    files = {}
    for item in row["assets"]:
        name = item["name"]
        size = item["size"]
        require(name in permitted and name not in files, "Unknown or repeated asset")
        require(
            item["browser_download_url"]
            == releases.SITE + "/releases/download/" + tag + "/" + name,
            "Unexpected download location",
        )
        cap = MAX_ASSET if name in names else 64 * 1024
        require(type(size) is int and 0 < size <= cap, "Invalid asset length")
        mark = item["digest"]
        require(
            isinstance(mark, str) and re.fullmatch("sha256:" + releases.HASH, mark),
            "Missing digest",
        )
        files[name] = (size, mark[7:])
    require(set(files) == permitted, "Incomplete public inventory")
    require(sum(s for s, _ in files.values()) <= MAX_TOTAL, "Release too large")
    check_remote(row, sha, tag, {k: h for k, (_, h) in files.items()}, draft=False)
    return files


def verify_files(root: Path, sha: str, run_id: str, v: str, hashes: dict[str, str]) -> None:
    actual = candidates(root, sha, run_id, v, hashes["SHA256SUMS"])
    require(actual == hashes, "Public checksums differ from downloads")
    for key, name in inventory(v).items():
        fingerprint = hashes[name]
        require(
            (root / (name + ".sha256")).read_bytes() == f"{fingerprint}  {name}\n".encode(),
            f"Invalid sidecar for {name}",
        )
        if key == "setup-server":
            gate.verify_server(root / name, v, fingerprint)
        elif key == "setup-sources":
            gate.verify_sources(root / name)
        elif key.startswith("wheels-"):
            _, distro, arch = key.split("-")
            gate.verify_wheels(root / name, v, fingerprint, distro, arch)


def download_all(output: Path, sha: str, run_id: str) -> None:
    require(re.fullmatch(r"[a-f0-9]{40}", sha), "Invalid commit")
    require(re.fullmatch(r"[1-9][0-9]{0,18}", run_id), "Invalid run")
    require(not output.exists() and not output.is_symlink(), "Choose a new directory")
    v = version()
    gate.validate_version(v)
    row = releases.metadata("/tags/v" + v)
    entries = remote_inventory(row, sha, v)
    hashes = {name: h for name, (_, h) in entries.items()}
    release = releases.parse_release(row)
    require(
        release in releases.discover(True) and release not in releases.discover(False),
        "Incorrect release channel",
    )
    require(release == releases.official(v, release.sha256), "Release changed")
    output.parent.mkdir(parents=True, exist_ok=True)
    total = sum(n for n, _ in entries.values())
    require(shutil.disk_usage(output.parent).free > total + 256 * 1024**2, "Insufficient space")
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        staging = Path(temp) / "download"
        staging.mkdir(mode=0o700)
        for name, (size, fingerprint) in sorted(entries.items()):
            if name == release.filename:
                releases.download(release, staging)
            else:
                releases.receive(
                    releases.SITE + "/releases/download/v" + v + "/" + name, size, staging / name
                )
            require(
                (staging / name).stat().st_size == size and digest(staging / name) == fingerprint,
                "Download mismatch " + name,
            )
            print("Checked", name, size, flush=True)
        verify_files(staging, sha, run_id, v, hashes)
        # Compare again after the download, before making the folder available.
        latest = releases.metadata("/tags/v" + v)
        require(
            remote_inventory(latest, sha, v) == entries and latest["id"] == row["id"],
            "Public inventory changed",
        )
        require(not output.exists() and not output.is_symlink(), "Output already exists")
        staging.rename(output)
    print(f"Checked {len(entries)} public files ({total} bytes) for {sha}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--run-id", required=True)
    args = parser.parse_args()
    require(
        subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        == args.commit,
        "Use the release checkout",
    )
    download_all(args.destination, args.commit, args.run_id)


if __name__ == "__main__":
    try:
        main()
    except (
        ValueError,
        KeyError,
        TypeError,
        OSError,
        releases.InvalidRelease,
        releases.Unavailable,
    ) as exc:
        # Never include a redirect URL or HTTP credentials in diagnostic output.
        raise SystemExit(
            "Download verification failed ("
            + type(exc).__name__
            + "). Check the tag, workflow, checkout and available disk space."
        ) from None
