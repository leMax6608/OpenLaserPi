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
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [
    str(ROOT / "backend"),
    str(ROOT / "deployment/raspberry-pi"),
    str(ROOT / "installer"),
]
import offline  # noqa: E402
from desktop.images import prepare as portable  # noqa: E402
from desktop.images.recipe import Base, Build, encode  # noqa: E402
from openlaserpi import VERSION  # noqa: E402
from openlaserpi.system import releases  # noqa: E402

MEDIA = ROOT / "deployment/image"
EDITION = {"arm64": "raspios-lite.json", "armhf": "raspios-lite-armhf.json"}
ICON = ROOT / "frontend/public/icon.png"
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
    require(stat.S_ISREG(source.lstat().st_mode), "Use regular files only")
    fd = os.open(source, os.O_NOFOLLOW | os.O_NONBLOCK | os.O_RDONLY)
    with os.fdopen(fd, "rb") as stream:
        require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), "Unexpected file type")
        with output.open("xb") as target:
            checksum = hashlib.sha256()
            while buf := stream.read(CHUNK):
                require(target.tell() + len(buf) <= maximum, "Input too large")
                target.write(buf)
                checksum.update(buf)
            require(exact is None or target.tell() == exact, "Input length mismatch")
            require(checksum.hexdigest() == expected, "Digest mismatch")


def distribution(arch: str) -> Base:
    require(arch in EDITION, "Unsupported Raspberry Pi OS architecture")
    base = Base(**json.loads((MEDIA / EDITION[arch]).read_bytes()))
    require(base.arch == arch, "Incorrect architecture in pinned distribution")
    return base


def fetch_system(source: Path | None, output: Path, system: Base) -> None:
    if source is not None:
        verified_copy(source, output, system.size, system.sha256, system.size)
        return
    with output.open("xb") as target:
        portable.download(system, target, portable.ignore)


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


def unpack(work: Path, system: Base):
    expected = system.extract_size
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
            not source.read(1) and checksum.hexdigest() == system.extract_sha256,
            "Incorrect OS image",
        )
    with (work / "root").open("rb") as root:
        root.seek(1080)
        require(root.read(2) == b"\x53\xef", "Expected ext4 filesystem")


def prepare(
    work: Path, server: Path, server_hash: str, wheels: Path, wheel_hash: str, system: Base
):
    release_copy = work / "server.tar.gz"
    verified_copy(server, release_copy, releases.MAX_DOWNLOAD, server_hash)
    releases.validate_archive(
        release_copy, releases.Release(VERSION, server_hash, release_copy.stat().st_size)
    )
    wheel_copy = work / "wheels.zip"
    verified_copy(wheels, wheel_copy, offline.MAX_PACK, wheel_hash)
    offline.verify(wheel_copy, wheel_hash, work / "verify-wheels", {**WHEELS, "arch": system.arch})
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


def recipe(work: Path, image: Path, plan: Build) -> None:
    """Only keep the portable recipe after a full desktop reconstruction."""
    target = image.with_name(portable.recipe_name(plan.system.arch))
    checks = target.with_name(target.name + ".sha256")
    require(not target.exists() and not checks.exists(), "Recipe output exists")
    draft = work / "image.olpi"
    print("Comparing the verified base and final image", flush=True)
    with lzma.open(work / "base.xz") as source, lzma.open(image) as result, draft.open("xb") as out:
        encode(plan, source, result, out)
    sha = digest(draft)
    kit = portable.Kit(plan.system, draft, sha, plan.server, ICON)
    # Use the same portable implementation and private output layout as Setup.
    print("Reconstructing the image with the packaged algorithm", flush=True)
    repo = portable.prepare(kit, work, work / "base.xz")
    entry = json.loads(repo.read_bytes())["os_list"][0]
    require(
        entry["extract_sha256"] == plan.digest and entry["extract_size"] == plan.size,
        "Desktop image mismatch",
    )
    with kit.open() as (metadata, _):
        require(metadata == plan, "Desktop input mismatch")
    with checks.open("x", encoding="ascii") as output:
        output.write(f"{sha}  {target.name}\n")
    os.link(draft, target)
    print("Verified portable input, raw image digest and recipe", plan.digest, sha, flush=True)


def pack(work: Path, output: Path, system: Base):
    image = output / portable.image_name(system.arch)
    checks = output / (image.name + ".sha256")
    repo = output / portable.MANIFEST_NAME
    icon = output / portable.ICON_NAME
    for dest in [image, checks, repo, icon]:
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
    local = portable.manifest(image, system, size, raw_hash.hexdigest(), temp.stat().st_size, sha)
    (work / "checks").write_text(f"{sha}  {image.name}\n")
    (work / "manifest").write_text(json.dumps(local, indent=2) + "\n")
    shutil.copyfile(ICON, work / "icon.png")
    for src, dest in [
        (work / "icon.png", icon),
        (temp, image),
        (work / "checks", checks),
        (work / "manifest", repo),
    ]:
        os.link(src, dest)
    print("Verified local image and Imager manifest", image, sha, flush=True)
    return image, size, raw_hash.hexdigest()


def build(args):
    require(sys.platform == "linux" and os.geteuid() != 0, "Run on Linux as a non-root user")
    system = distribution(args.arch)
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
        prepare(work, args.server, args.server_sha256, args.wheels, args.wheels_sha256, system)
        fetch_system(args.base, work / "base.xz", system)
        unpack(work, system)
        inject(work)
        if args.check_userspace:
            subprocess.run(
                ["bash", str(ROOT / "scripts/check_pi_image.sh"), str(work), system.arch],
                check=True,
            )
        image, size, raw_hash = pack(work, output, system)
        if args.setup_recipe:
            recipe(
                work,
                image,
                Build(system, args.server_sha256, args.wheels_sha256, size, raw_hash),
            )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument(
        "--arch",
        choices=sorted(EDITION),
        default="arm64",
        help="Pinned Raspberry Pi OS Lite userspace",
    )
    source = cli.add_mutually_exclusive_group(required=True)
    source.add_argument("--base", type=Path)
    source.add_argument("--download-base", action="store_true")
    cli.add_argument("--server", type=Path, required=True)
    cli.add_argument("--server-sha256", required=True)
    cli.add_argument("--wheels", type=Path, required=True)
    cli.add_argument("--wheels-sha256", required=True)
    cli.add_argument("--output", type=Path, required=True)
    cli.add_argument("--check-userspace", action="store_true")
    cli.add_argument(
        "--setup-recipe",
        action="store_true",
        help="Reconstruct, compare and retain the desktop input",
    )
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
