"""Fixed target-side script sent over a verified SSH channel. Linux, Python standard library."""

import hashlib
import http.client
import importlib.util
import json
import os
import platform
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from typing import Any, NoReturn

BASE = Path("/opt/openlaserpi")
ENV = Path("/etc/openlaserpi/server.env")
MAX_PACKAGE = 32 * 1024**2
STAGES = ("packages", "runtime", "maintenance", "service")


def emit(**values: Any):
    print(json.dumps(values, separators=(",", ":")), flush=True)


def stop(code: str) -> NoReturn:
    emit(error=code)
    raise SystemExit(30)


def offline_ready() -> bool:
    return bool(
        shutil.which("curl")
        and importlib.util.find_spec("venv")
        and importlib.util.find_spec("ensurepip")
        and sys.implementation.name == "cpython"
    )


def probe():
    if not (
        sys.platform == "linux"
        and Path("/etc/debian_version").exists()
        and Path("/run/systemd/system").is_dir()
    ):
        stop("platform")
    info = platform.freedesktop_os_release()
    arch = subprocess.check_output(["dpkg", "--print-architecture"], timeout=5, text=True).strip()
    if arch == "armhf" and platform.machine() not in ("armv7l", "armv8l", "aarch64"):
        stop("platform")
    if not shutil.which("sudo"):
        stop("sudo")
    ready = (
        subprocess.run(
            ["sudo", "-n", "/usr/bin/true"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=8,
        ).returncode
        == 0
    )
    managed = (BASE / "managed").is_file()
    if not managed and (BASE.exists() or Path("/etc/systemd/system/openlaserpi.service").exists()):
        stop("unmanaged")
    current = BASE / "current/backend/openlaserpi/__init__.py"
    version = ""
    if current.is_file() and managed:
        match = re.search(r'^VERSION = "([0-9a-z.-]+)"', current.read_text()[:4096], re.M)
        if not match:
            stop("unmanaged")
        version = match[1]
    emit(
        os=info.get("ID", "linux"),
        release=info.get("VERSION_ID", ""),
        arch=arch,
        codename=info.get("VERSION_CODENAME", ""),
        runtime=offline_ready(),
        acl=os.access("/usr/bin/setfacl", os.X_OK),
        python=platform.python_version(),
        sudo=ready,
        free=shutil.disk_usage("/var").free,
        installed=version,
        managed=managed,
    )


def verify_health(version: str):
    port = 8787
    lan = False
    settings = ENV.read_text().splitlines()
    for line in settings:
        if line.startswith("OLP_PORT="):
            port = int(line.split("=")[1])
        if line == "OLP_HOST=0.0.0.0":
            lan = True
    if not 1 <= port <= 65535:
        stop("health")
    result = subprocess.run(["systemctl", "is-active", "--quiet", "openlaserpi"], timeout=12)
    if result.returncode:
        stop("health")
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=6)
    try:
        client.request("GET", "/api/health")
        response = client.getresponse()
        data = json.loads(response.read(4096))
        if response.status != 200 or data.get("ok") is not True or data.get("version") != version:
            stop("health")
    except (OSError, ValueError, http.client.HTTPException):
        stop("health")
    finally:
        client.close()
    usb = (
        "OLP_SERIAL_DIAGNOSTICS=1" in settings
        and "OLP_SERIAL_CONTROL=1" in settings
        and os.access(BASE / "current/deployment/raspberry-pi/usb_setup.py", os.X_OK)
    )
    emit(ok=True, port=port, lan=lan, version=version, usb=usb)


def check_copy(upload: str, sha: str, archive: Path):
    if not re.fullmatch(r"/tmp/openlaserpi-setup-[a-zA-Z0-9_-]{8}", upload) or not re.fullmatch(
        "[a-f0-9]{64}", sha
    ):
        stop("transfer")
    if archive.name not in ("server.tar.gz", "wheels.zip"):
        stop("transfer")
    limit = MAX_PACKAGE if archive.name == "server.tar.gz" else 96 * 1024**2
    directory = os.open(upload, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        fd = os.open(archive.name, os.O_NONBLOCK | os.O_RDONLY | os.O_NOFOLLOW, dir_fd=directory)
        with os.fdopen(fd, "rb") as src, archive.open("xb") as dest:
            info = os.fstat(src.fileno())
            if not stat.S_ISREG(info.st_mode) or not 1 <= info.st_size <= limit:
                stop("transfer")
            left = info.st_size
            while left:
                chunk = src.read(min(131072, left))
                if not chunk:
                    stop("transfer")
                dest.write(chunk)
                left -= len(chunk)
    finally:
        os.close(directory)
    with archive.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != sha:
            stop("checksum")


def extract(archive: Path, folder: Path, version: str):
    # The desktop has already checked the digest, expansion limit and manifest.
    prefix = "openlaserpi-" + version + "/"
    total = 0
    with tarfile.open(archive, mode="r:gz") as tar:
        for index, item in enumerate(tar):
            if (
                index >= 4000
                or item.type not in (tarfile.REGTYPE, tarfile.AREGTYPE)
                or item.sparse
                or not item.name.startswith(prefix)
            ):
                stop("archive")
            name = item.name[len(prefix) :]
            total += item.size
            if (
                not re.fullmatch(r"[a-zA-Z0-9@_+./-]{1,250}", name)
                or any(p in ("", ".", "..") for p in name.split("/"))
                or total > 96 * 1024**2
            ):
                stop("archive")
            path = folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            data = tar.extractfile(item)
            if data is None:
                stop("archive")
            with data, path.open("xb") as out:
                shutil.copyfileobj(data, out)


def install(upload: str, sha: str, version: str, mode: str, pack_sha: str | None = None):
    if (
        os.geteuid() != 0
        or mode not in ("lan", "local", "local-usb", "lan-usb")
        or not re.fullmatch("[a-z0-9.-]{1,50}", version)
    ):
        stop("sudo")
    emit(stage="verifyRemote")
    with tempfile.TemporaryDirectory(dir="/var/tmp", prefix="openlaserpi-") as tmp:
        folder = Path(tmp)
        archive = folder / "server.tar.gz"
        check_copy(upload, sha, archive)
        extract(archive, folder, version)
        args = ["/bin/bash", str(folder / "install.sh")]
        if pack_sha is None:
            args.append("--install-deps")
        else:
            if not offline_ready():
                stop("prerequisites")
            pack = folder / "wheels.zip"
            check_copy(upload, pack_sha, pack)
            args.extend(["--offline=" + str(pack), "--sha256=" + pack_sha])
        if mode in ("lan", "lan-usb"):
            args.append("--lan")
        if mode.endswith("-usb"):
            if pack_sha is not None and not os.access("/usr/bin/setfacl", os.X_OK):
                stop("usbAcl")
            args.append("--serial-control")
        failed = "installation"
        with subprocess.Popen(
            args,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            cwd=folder,
            env={"HOME": "/root", "PATH": "/usr/sbin:/usr/bin:/sbin:/bin"},
        ) as process:
            assert process.stdout is not None
            for line in process.stdout:
                value = line.decode("utf8", "replace").strip()
                if value.startswith("OLP_STAGE=") and value[10:] in STAGES:
                    emit(stage=value[10:])
                if (
                    "Server busy" in value
                    or "interrupted work" in value
                    or "idle simulator" in value
                ):
                    failed = "busy"
                elif "existing unmanaged" in value.lower() or "Unmanaged installation" in value:
                    failed = "unmanaged"
                elif "No space left" in value or "free space required" in value:
                    failed = "storage"
                elif "Cannot use offline dependencies:" in value:
                    failed = "packPlatform"
                elif "Health verification failed" in value:
                    failed = "health"
            if process.wait():
                stop(failed)
    emit(stage="checkHealth")
    verify_health(version)


def main(args: list[str]):
    if args == ["probe"]:
        probe()
    elif args == ["stage"]:
        emit(folder=tempfile.mkdtemp(dir="/tmp", prefix="openlaserpi-setup-"))
    elif args[:1] == ["install"] and len(args) in (5, 6):
        install(*args[1:])
    else:
        stop("protocol")


if __name__ == "__main__":
    os.umask(0o022)
    try:
        main(sys.argv[1:])
    except Exception:
        stop("target")
