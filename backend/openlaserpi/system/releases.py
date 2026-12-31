"""Shared release client. Standard library only, no local credentials or private APIs."""

import gzip
import hashlib
import http.client
import json
import os
import re
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

OWNER = "leMax6608/OpenLaserPi"
SITE = "https://github.com/" + OWNER
API = "https://api.github.com/repos/" + OWNER + "/releases"
VERSION = (
    r"(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})(?:-(alpha|beta|rc)\.(0|[1-9]\d{0,5}))?"
)
HASH = r"[a-f0-9]{64}"
MAX_DOWNLOAD = 32 * 1024**2
MAX_EXPANDED = 96 * 1024**2
MAX_METADATA = 4 * 1024**2
MAX_ASSET = 96 * 1024**2
MAX_DESKTOP = 128 * 1024**2
BLOCK = 128 * 1024
HOSTS = {
    "api.github.com",
    "github.com",
    "release-assets.githubusercontent.com",
    "objects.githubusercontent.com",
}


class InvalidRelease(Exception):
    """The selected build cannot be verified."""


class Unavailable(Exception):
    """GitHub could not be contacted or returned no usable response."""


def require(ok: object) -> None:
    if not ok:
        raise InvalidRelease


def version_key(version: str) -> tuple[int, ...]:
    match = re.fullmatch(VERSION, version, re.ASCII)
    if not match:
        raise InvalidRelease
    major, minor, patch, phase, seq = match.groups()
    return (
        int(major),
        int(minor),
        int(patch),
        ("alpha", "beta", "rc", None).index(phase),
        int(seq or 0),
    )


def url_allowed(url: str) -> bool:
    try:
        parts = urlsplit(url)
        return parts.scheme == "https" and parts.netloc in HOSTS
    except ValueError:
        return False


class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        require(url_allowed(newurl))
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url: str):
    require(url_allowed(url))
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), Redirect())
    headers = {"User-Agent": "OpenLaserPi-Setup"}
    if url.startswith(API):
        headers["Accept"] = "application/vnd.github+json"
    return opener.open(urllib.request.Request(url, headers=headers), timeout=15)


@dataclass(frozen=True)
class Release:
    version: str
    sha256: str
    size: int
    notes: str = ""

    def __post_init__(self):
        version_key(self.version)
        require(re.fullmatch(HASH, self.sha256))
        require(type(self.size) is int and 0 < self.size <= MAX_DOWNLOAD)

    @property
    def filename(self) -> str:
        return "openlaserpi-" + self.version + "-server.tar.gz"

    @property
    def url(self) -> str:
        return SITE + "/releases/download/v" + self.version + "/" + self.filename

    @property
    def page(self) -> str:
        return SITE + "/releases/tag/v" + self.version

    def summary(self) -> dict[str, Any]:
        return {
            "version": self.version,
            "sha256": self.sha256,
            "size": self.size,
            "notes": self.notes,
            "page": self.page,
        }


def impact(notes: str, current: str) -> dict[str, Any]:
    """Read optional, explicit release notes. Do not infer changes from prose."""

    def field(name: str) -> str:
        prefix = name + ":"
        values = [
            line[len(prefix) :].strip() for line in notes.splitlines() if line.startswith(prefix)
        ]
        return values[0] if len(values) == 1 else ""

    minimum = field("Minimum OpenLaserPi")
    usb = field("USB setup")
    names = [name.strip() for name in field("Affected protocols").split(",")]
    known = {"simulator", "grbl", "grblhal", "fluidnc"}
    valid = re.fullmatch(VERSION, minimum, re.ASCII) is not None
    return {
        "minimum": minimum if valid else None,
        "meetsMinimum": version_key(current) >= version_key(minimum) if valid else None,
        "usb": usb if usb in ("review", "unchanged", "repeat") else None,
        "protocols": (
            [] if names == ["none"] else sorted(set(names)) if set(names) <= known else None
        ),
    }


def parse_release(row: dict[str, Any]) -> Release:
    version = row["tag_name"].removeprefix("v")
    require(row["tag_name"] == "v" + version)
    require(row["draft"] is False and row["prerelease"] is ("-" in version))
    filename = "openlaserpi-" + version + "-server.tar.gz"
    items = [item for item in row["assets"] if item["name"] == filename]
    require(len(items) == 1)
    item = items[0]
    require(item["state"] == "uploaded")
    require(item["digest"].startswith("sha256:"))
    release = Release(version, item["digest"][7:], item["size"], str(row.get("body") or "")[:6000])
    require(item["browser_download_url"] == release.url)
    return release


def metadata(suffix: str):
    try:
        with fetch(API + suffix) as response:
            data = response.read(MAX_METADATA + 1)
        require(len(data) <= MAX_METADATA)
        return json.loads(data)
    except (ValueError, RecursionError, http.client.HTTPException, OSError) as exc:
        raise Unavailable from exc


def discover(preview: bool) -> list[Release]:
    rows = metadata("?per_page=50")
    require(isinstance(rows, list) and len(rows) <= 50)
    result = []
    for row in rows:
        try:
            release = parse_release(row)
        except (InvalidRelease, AttributeError, TypeError, KeyError):
            continue
        if preview or "-" not in release.version:
            result.append(release)
    return sorted(result, key=lambda r: version_key(r.version), reverse=True)


def official(version: str, sha: str) -> Release:
    version_key(version)
    try:
        entry = parse_release(metadata("/tags/v" + version))
    except (TypeError, AttributeError, KeyError) as exc:
        raise InvalidRelease from exc
    require(entry.version == version and entry.sha256 == sha)
    return entry


def verify_file(path: Path, release: Release) -> None:
    require(path.is_file() and not path.is_symlink() and path.stat().st_size == release.size)
    with path.open("rb") as src:
        require(hashlib.file_digest(src, "sha256").hexdigest() == release.sha256)


def validate_archive(path: Path, release: Release, destination: Path | None = None) -> None:
    """Check all bytes, limit gzip expansion and copy regular files only to fresh storage."""
    verify_file(path, release)
    prefix = "openlaserpi-" + release.version + "/"
    files: dict[str, str] = {}
    manifest = b""
    try:
        with tempfile.TemporaryFile() as temp:
            with gzip.open(path, "rb") as data:
                while block := data.read(BLOCK):
                    require(temp.tell() + len(block) <= MAX_EXPANDED)
                    temp.write(block)
            temp.seek(0)
            with tarfile.open(fileobj=temp, mode="r:") as archive:
                for item in archive:
                    require(item.name.startswith(prefix))
                    relative = item.name[len(prefix) :]
                    require(item.type in (tarfile.REGTYPE, tarfile.AREGTYPE) and not item.sparse)
                    require(re.fullmatch(r"[a-zA-Z0-9@_+./-]{1,250}", relative))
                    require(all(p not in ("", ".", "..") for p in relative.split("/")))
                    require(
                        len(files) < 4000 and relative not in files and item.size <= 16 * 1024**2
                    )
                    stream = archive.extractfile(item)
                    if stream is None:
                        raise InvalidRelease
                    with stream:
                        body = stream.read(item.size + 1)
                    require(len(body) == item.size)
                    if relative == "SHA256SUMS":
                        require(not manifest and len(body) < 1024**2)
                        manifest = body
                    else:
                        files[relative] = hashlib.sha256(body).hexdigest()
                    if destination is not None:
                        target = destination / relative
                        target.parent.mkdir(parents=True, exist_ok=True)
                        with target.open("xb") as out:
                            out.write(body)
            required = {
                "install.sh",
                "uninstall.sh",
                "frontend/dist/index.html",
                "backend/openlaserpi/__init__.py",
                "scripts/package_server.py",
            }
            require(required.issubset(files))
            require(manifest == "".join(f"{sha}  {name}\n" for name, sha in files.items()).encode())
    except (
        tarfile.TarError,
        EOFError,
        gzip.BadGzipFile,
        zlib.error,
        UnicodeError,
        ValueError,
    ) as exc:
        raise InvalidRelease from exc


def receive(url: str, size: int, file: Path, *, limit: int = MAX_ASSET) -> None:
    """Retrieve a bounded asset into fresh private storage. Verify its digest before use."""
    require(type(limit) is int and type(size) is int and 0 < size <= limit <= MAX_DESKTOP)
    try:
        deadline = time.monotonic() + 120
        with fetch(url) as src, file.open("xb") as out:
            while block := src.read(BLOCK):
                require(out.tell() + len(block) <= size)
                if time.monotonic() > deadline:
                    raise Unavailable
                out.write(block)
            out.flush()
            os.fsync(out.fileno())
    except (OSError, http.client.HTTPException) as exc:
        raise Unavailable from exc
    require(file.stat().st_size == size)


def download(release: Release, folder: Path) -> Path:
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = folder / release.filename
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        file = Path(temp) / "download"
        receive(release.url, release.size, file)
        validate_archive(file, release)
        os.replace(file, target)
    return target
