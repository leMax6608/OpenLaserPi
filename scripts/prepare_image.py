"""Build a new Imager-compatible file as an unprivileged user. No block device access."""

import argparse
import hashlib
import json
import lzma
import os
import re
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "deployment/raspberry-pi")]
import offline  # noqa: E402
from openlaserpi import VERSION  # noqa: E402
from openlaserpi.system import releases  # noqa: E402

MEDIA = ROOT / "deployment/image"
OS = json.loads((MEDIA / "raspios-lite.json").read_text())
SEED = "/usr/local/share/openlaserpi-seed"
UNIT = "openlaserpi-firstboot.service"
TIMER = "openlaserpi-firstboot.timer"
SYSTEM = "/etc/systemd/system"
CHUNK = 1024**2
# The OS may allocate half the remaining space for swap on its first boot.
SEED_TARGET = 2304 * CHUNK
MINIMUM_FREE = 2048 * CHUNK
WHEELS = {
    "release": "trixie",
    "arch": "arm64",
    "python": "cp313",
    "version": VERSION,
    "lock": hashlib.sha256(offline.LOCK.read_bytes()).hexdigest(),
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verified_copy(source, output, maximum, expected, exact=None):
    """Only copy pinned input into a fresh regular file. Do not follow symlinks."""
    require(re.fullmatch(r"[a-f0-9]{64}", expected), "Use the trusted 64-character SHA-256")
    if source is None:
        url = OS["url"]
        require(
            url.startswith("https://downloads.raspberrypi.com/raspios_lite_arm64/"),
            "Unexpected image host",
        )
        stream = urllib.request.urlopen(url, timeout=120)
    else:
        require(stat.S_ISREG(source.lstat().st_mode), "Use regular files only")
        fd = os.open(source, os.O_NOFOLLOW | os.O_NONBLOCK | os.O_RDONLY)
        stream = os.fdopen(fd, "rb")
    with stream:
        if source is not None:
            require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), "Unexpected file type")
        with output.open("xb") as target:
            checksum = hashlib.sha256()
            while buf := stream.read(CHUNK):
                require(target.tell() + len(buf) <= maximum, "Input too large")
                target.write(buf)
                checksum.update(buf)
            require(exact is None or target.tell() == exact, "Input length mismatch")
            require(checksum.hexdigest() == expected, "Digest mismatch")


def layout(mbr: bytes, length: int) -> tuple[int, int]:
    require(len(mbr) == 512 and mbr[510:] == b"\x55\xaa", "Missing MBR signature")
    entries = [struct.unpack_from("<4xB3xII", mbr, 446 + idx * 16) for idx in range(4)]
    boot, root, *others = entries
    require(boot[0] in (0x0B, 0x0C) and root[0] == 0x83, "Unexpected partition types")
    require(not any(any(item) for item in others), "Extra partitions")
    require(boot[1] > 0 and boot[2] > 0 and boot[1] + boot[2] <= root[1], "Partition overlap")
    offset, size = root[1] * 512, root[2] * 512
    require(size > 0 and offset + size <= length, "Invalid root partition")
    return offset, size


def unpack(work: Path):
    expected = OS["extract_size"]
    checksum = hashlib.sha256()
    with lzma.open(work / "base.xz") as source:
        mbr = source.read(512)
        checksum.update(mbr)
        offset, size = layout(mbr, expected)
        for name, amount in [
            ("boot", offset - 512),
            ("root", size),
            ("tail", expected - offset - size),
        ]:
            with (work / name).open("xb") as target:
                if name == "boot":
                    target.write(mbr)
                while amount:
                    buf = source.read(min(amount, CHUNK))
                    require(buf, "Truncated image")
                    target.write(buf)
                    checksum.update(buf)
                    amount -= len(buf)
        require(
            not source.read(1) and checksum.hexdigest() == OS["extract_sha256"],
            "Incorrect OS image",
        )
    with (work / "root").open("rb") as root:
        root.seek(1080)
        require(root.read(2) == b"\x53\xef", "Expected ext4 filesystem")


def prepare(work: Path, server: Path, server_hash: str, wheels: Path, wheel_hash: str):
    release_copy = work / "server.tar.gz"
    verified_copy(server, release_copy, releases.MAX_DOWNLOAD, server_hash)
    releases.validate_archive(
        release_copy, releases.Release(VERSION, server_hash, release_copy.stat().st_size)
    )
    wheel_copy = work / "wheels.zip"
    verified_copy(wheels, wheel_copy, offline.MAX_PACK, wheel_hash)
    offline.verify(wheel_copy, wheel_hash, work / "verify-wheels", WHEELS)
    (work / "SHA256SUMS").write_text(f"{server_hash}  server.tar.gz\n{wheel_hash}  wheels.zip\n")
    for item in (UNIT, TIMER, "provision.sh"):
        shutil.copyfile(MEDIA / item, work / item)


def tool(work: Path, name: str, *args: str):
    require(name in {"debugfs", "e2fsck", "resize2fs"}, "Unexpected filesystem tool")
    require(stat.S_ISREG((work / "root").lstat().st_mode), "Regular filesystem file required")
    result = subprocess.run(
        ["/usr/sbin/" + name, *args, "root"],
        cwd=work,
        check=True,
        text=True,
        capture_output=True,
        env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C"},
    )
    return result.stdout


def free_space(stats: str) -> int:
    free = int(re.search(r"Free blocks:\s+([0-9]+)", stats)[1])
    reserve = int(re.search(r"Reserved block count:\s+([0-9]+)", stats)[1])
    block = int(re.search(r"Block size:\s+([0-9]+)", stats)[1])
    return max(0, free - reserve) * block


def expansion(available: int) -> int:
    unit = 128 * CHUNK
    return ((max(0, SEED_TARGET - available) + unit - 1) // unit) * unit


def inject(work: Path):
    tool(work, "e2fsck", "-fn")
    available = free_space(tool(work, "debugfs", "-R", "stats"))
    # Allow for package extraction and a Python environment even before OS expansion.
    if extra := expansion(available):
        # Grow a private copy only. Partition one and the MBR disk identity remain untouched.
        with (work / "root").open("r+b") as output:
            output.truncate(output.seek(0, 2) + extra)
        with (work / "boot").open("r+b") as boot:
            boot.seek(446 + 16 + 12)
            sectors = struct.unpack("<I", boot.read(4))[0]
            boot.seek(-4, 1)
            boot.write(struct.pack("<I", sectors + extra // 512))
        # A read-only e2fsck cannot record a clean check for resize2fs.
        tool(work, "e2fsck", "-fp")
        tool(work, "resize2fs")
    items = {
        item: SEED + "/" + item
        for item in ("server.tar.gz", "wheels.zip", "SHA256SUMS", "provision.sh")
    }
    items[UNIT] = SYSTEM + "/" + UNIT
    items[TIMER] = SYSTEM + "/" + TIMER
    # cloud-final can run after multi-user.target. Directly enabling our service
    # on that target would add a conflicting implicit Before= dependency.
    parent = SYSTEM + "/timers.target.wants"
    link = parent + "/" + TIMER
    commands = ["mkdir " + SEED, "sif " + SEED + " mode 040700"]
    if "Type: directory" not in tool(work, "debugfs", "-R", "stat " + parent):
        commands.append("mkdir " + parent)
    for local, remote in items.items():
        commands.extend(
            [
                f"write {local} {remote}",
                f"sif {remote} uid 0",
                f"sif {remote} gid 0",
                f"sif {remote} mode " + ("0100644" if local in (UNIT, TIMER) else "0100600"),
            ]
        )
    commands.append(f"symlink {link} ../{TIMER}")
    (work / "commands").write_text("\n".join(commands) + "\n")
    tool(work, "debugfs", "-w", "-f", "commands")
    tool(work, "e2fsck", "-fn")
    require(
        free_space(tool(work, "debugfs", "-R", "stats")) >= MINIMUM_FREE,
        "Insufficient free space in prepared image",
    )
    for local, remote in items.items():
        tool(work, "debugfs", "-R", f"dump {remote} copy-{local}")
        require(digest(work / local) == digest(work / ("copy-" + local)), "Injected file changed")
    require(
        "../" + TIMER in tool(work, "debugfs", "-R", "stat " + link), "First boot unit not enabled"
    )
    print("Verified filesystem, first boot link and all injected bytes.", flush=True)


def manifest(image: Path, raw_size: int, raw_hash: str, compressed_size: int, compressed_hash: str):
    devices = [
        {"name": device, "tags": [tag], "matching_type": "inclusive"}
        for device, tag in OS["devices"].items()
    ]
    return {
        "imager": {"devices": devices},
        "os_list": [
            {
                "name": "OpenLaserPi " + VERSION + " (experimental)",
                "description": "Raspberry Pi OS Lite 64-bit, local simulation. First boot provisions the server.",
                "url": image.resolve().as_uri(),
                "extract_size": raw_size,
                "extract_sha256": raw_hash,
                "image_download_size": compressed_size,
                "image_download_sha256": compressed_hash,
                "init_format": OS["init_format"],
                "devices": sorted(set(OS["devices"].values())),
            }
        ],
    }


def pack(work: Path, output: Path):
    image = output / f"openlaserpi-{VERSION}-trixie-arm64.img.xz"
    checks = output / (image.name + ".sha256")
    repo = output / "OpenLaserPi.rpi-imager-manifest"
    for dest in [image, checks, repo]:
        require(not dest.exists() and not dest.is_symlink(), "Output already exists")
    temp = work / "result.xz"
    raw_hash = hashlib.sha256()
    size = 0
    with (
        temp.open("xb") as file,
        subprocess.Popen(
            ["/usr/bin/xz", "-T2", "-1", "--check=crc64", "-c"],
            stdout=file,
            stdin=subprocess.PIPE,
            env={"PATH": "/usr/bin:/bin"},
        ) as xz,
    ):
        for name in ("boot", "root", "tail"):
            with (work / name).open("rb") as source:
                while data := source.read(CHUNK):
                    raw_hash.update(data)
                    xz.stdin.write(data)
                    size += len(data)
        xz.stdin.close()
        require(xz.wait() == 0, "Compression failed")
    with lzma.open(temp) as stream:
        mbr = stream.read(512)
        require(
            layout(mbr, size) == ((work / "boot").stat().st_size, (work / "root").stat().st_size),
            "Partition table mismatch",
        )
        verified = hashlib.sha256(mbr)
        while buf := stream.read(CHUNK):
            verified.update(buf)
        require(verified.digest() == raw_hash.digest(), "Image verification failed")
    sha = digest(temp)
    local = manifest(image, size, raw_hash.hexdigest(), temp.stat().st_size, sha)
    (work / "checks").write_text(f"{sha}  {image.name}\n")
    (work / "manifest").write_text(json.dumps(local, indent=2) + "\n")
    for src, dest in [(temp, image), (work / "checks", checks), (work / "manifest", repo)]:
        os.link(src, dest)
    print("Verified local image and Imager manifest", image, sha, flush=True)


def build(args):
    require(sys.platform == "linux" and os.geteuid() != 0, "Run on Linux as a non-root user")
    os.umask(0o077)
    output = args.output
    require(not output.is_symlink(), "Use a private local directory")
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(
        output.stat().st_uid == os.geteuid() and output.stat().st_mode & 0o022 == 0,
        "Output directory must be owned by you and not writable by others",
    )
    require(shutil.disk_usage(output).free >= 8 * 1024**3, "Allow at least 8 GiB of free space")
    with tempfile.TemporaryDirectory(dir=output, prefix="build-") as directory:
        work = Path(directory).resolve()
        prepare(work, args.server, args.server_sha256, args.wheels, args.wheels_sha256)
        verified_copy(args.base, work / "base.xz", OS["size"], OS["sha256"], OS["size"])
        unpack(work)
        inject(work)
        if args.check_userspace:
            subprocess.run(["bash", str(ROOT / "scripts/check_pi_image.sh"), str(work)], check=True)
        pack(work, output)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    source = cli.add_mutually_exclusive_group(required=True)
    source.add_argument("--base", type=Path)
    source.add_argument("--download-base", action="store_true")
    cli.add_argument("--server", type=Path, required=True)
    cli.add_argument("--server-sha256", required=True)
    cli.add_argument("--wheels", type=Path, required=True)
    cli.add_argument("--wheels-sha256", required=True)
    cli.add_argument("--output", type=Path, required=True)
    cli.add_argument("--check-userspace", action="store_true")
    try:
        build(cli.parse_args())
    except (
        OSError,
        ValueError,
        lzma.LZMAError,
        subprocess.SubprocessError,
        releases.InvalidRelease,
    ) as e:
        if isinstance(e, subprocess.CalledProcessError) and e.stderr:
            print(e.stderr[-1200:], file=sys.stderr)
        raise SystemExit(f"Image preparation failed: {e or 'invalid release'}") from None
