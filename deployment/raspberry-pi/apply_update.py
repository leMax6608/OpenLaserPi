"""Interactive native update. The web service never executes this privileged entry point."""

import os
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

BASE = Path("/opt/openlaserpi")
ROOT = (BASE / "current").resolve()
UPDATES = Path("/var/lib/openlaserpi/updates")
sys.path.insert(0, str(ROOT / "backend"))

from openlaserpi import VERSION  # noqa: E402
from openlaserpi.system import releases  # noqa: E402


def copy_staged(entry: releases.Release, folder: Path) -> Path:
    """Copy the exact byte count from an untrusted staging area to a new root-owned file."""
    result = folder / entry.filename
    directory = os.open(UPDATES, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        fd = os.open(entry.filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        with os.fdopen(fd, "rb") as source, result.open("xb") as target:
            info = os.fstat(source.fileno())
            releases.require(stat.S_ISREG(info.st_mode) and info.st_size == entry.size)
            remaining = entry.size
            while remaining:
                chunk = source.read(min(remaining, releases.BLOCK))
                releases.require(chunk)
                target.write(chunk)
                remaining -= len(chunk)
    finally:
        os.close(directory)
    return result


def apply(version: str, sha: str):
    releases.require(releases.version_key(version) > releases.version_key(VERSION))
    entry = releases.official(version, sha)
    with tempfile.TemporaryDirectory(dir=BASE, prefix="incoming-") as tmp:
        package = copy_staged(entry, Path(tmp))
        build = Path(tmp) / "source"
        build.mkdir()
        releases.validate_archive(package, entry, build)
        print(f"Verified the GitHub digest and inner manifest of v{version}.", flush=True)
        subprocess.run(
            ["/bin/bash", str(build / "install.sh")],
            check=True,
            cwd=build,
            env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "HOME": "/root"},
        )


if __name__ == "__main__":
    if (
        len(sys.argv) != 3
        or not sys.flags.isolated
        or os.geteuid() != 0
        or not (BASE / "managed").is_file()
        or ROOT.parent != BASE / "releases"
        or Path(__file__).resolve() != ROOT / "deployment/raspberry-pi/apply_update.py"
    ):
        raise SystemExit(
            "Run sudo python3 -I /opt/openlaserpi/current/deployment/raspberry-pi/apply_update.py VERSION SHA256 on a native installation."
        )
    try:
        apply(sys.argv[1], sys.argv[2])
    except releases.InvalidRelease:
        raise SystemExit(
            "Release or staged package failed verification. Nothing was installed."
        ) from None
    except releases.Unavailable:
        raise SystemExit("GitHub metadata unavailable. Retry later.") from None
    except (OSError, subprocess.CalledProcessError):
        raise SystemExit(
            "Cannot apply this release. Check disk space, service health and the rollback guide."
        ) from None
