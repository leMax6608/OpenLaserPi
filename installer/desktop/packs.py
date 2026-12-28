"""Match an offline dependency pack to an exact server build and SSH target."""

import hashlib
import json
import re
import tarfile
import zipfile
from dataclasses import dataclass
from pathlib import Path

from openlaserpi.system import releases

from .network import Failure

MAX_PACK = 96 * 1024**2
PYTHON = {"bookworm": "cp311", "trixie": "cp313", "noble": "cp312"}


@dataclass(frozen=True)
class Platform:
    release: str
    arch: str
    python: str

    def __post_init__(self):
        if (
            PYTHON.get(self.release) != self.python
            or self.arch not in ("amd64", "arm64", "armhf")
            or self.arch == "armhf"
            and self.release == "noble"
        ):
            raise Failure("packPlatform")

    def filename(self, version: str) -> str:
        return f"openlaserpi-{version}-wheels-{self.release}-{self.arch}-{self.python}.zip"


@dataclass(frozen=True)
class Pack:
    server: releases.Release
    target: Platform
    digest: str
    size: int
    file: Path | None = None

    def __post_init__(self):
        if (
            not re.fullmatch(releases.HASH, self.digest)
            or type(self.size) is not int
            or not 1 <= self.size <= MAX_PACK
        ):
            raise Failure("packChecksum")

    @property
    def name(self) -> str:
        return self.target.filename(self.server.version)

    @property
    def url(self) -> str:
        return releases.SITE + "/releases/download/v" + self.server.version + "/" + self.name

    @classmethod
    def official(cls, server: releases.Release, target: Platform) -> "Pack":
        try:
            row = releases.metadata("/tags/v" + server.version)
            canonical = releases.parse_release(row)
            releases.require(
                (canonical.version, canonical.sha256, canonical.size)
                == (server.version, server.sha256, server.size)
            )
            name = target.filename(server.version)
            (item,) = (v for v in row["assets"] if v["name"] == name)
            releases.require(item["state"] == "uploaded")
            releases.require(item["digest"].startswith("sha256:"))
            pack = cls(server, target, item["digest"][7:], item["size"])
            releases.require(item["browser_download_url"] == pack.url)
            return pack
        except releases.Unavailable as exc:
            raise Failure("github") from exc
        except (ValueError, TypeError, KeyError, AttributeError, releases.InvalidRelease) as exc:
            raise Failure("packRelease") from exc

    @classmethod
    def local(cls, server: releases.Release, target: Platform, file: Path, sha: str) -> "Pack":
        if file.name != target.filename(server.version):
            raise Failure("packPlatform")
        try:
            pack = cls(server, target, sha.strip().lower(), file.stat().st_size, file)
        except OSError as exc:
            raise Failure("packChecksum") from exc
        pack._inspect(file)
        return pack

    def _inspect(self, file: Path) -> str:
        """Read only one bounded field after authentication. Extraction belongs to the Pi."""
        try:
            if file.is_symlink() or not file.is_file() or file.stat().st_size != self.size:
                raise Failure("packChecksum")
            with file.open("rb") as src:
                if hashlib.file_digest(src, "sha256").hexdigest() != self.digest:
                    raise Failure("packChecksum")
                src.seek(0)
                with zipfile.ZipFile(src) as z:
                    members = z.infolist()
                    if not (
                        1 < len(members) <= 100
                        and len(set(z.namelist())) == len(members)
                        and sum(item.file_size for item in members) <= MAX_PACK
                        and all(
                            item.compress_type == zipfile.ZIP_STORED and not item.flag_bits & 1
                            for item in members
                        )
                    ):
                        raise Failure("packPlatform")
                    header = z.getinfo("openlaserpi.json")
                    if header.file_size >= 4096:
                        raise Failure("packPlatform")
                    data = json.loads(z.read(header))
                    lock = str(data.pop("lock"))
                    if not re.fullmatch(releases.HASH, lock) or data != {
                        "version": self.server.version,
                        "arch": self.target.arch,
                        "release": self.target.release,
                        "python": self.target.python,
                    }:
                        raise Failure("packPlatform")
                    return lock
        except (
            OSError,
            ValueError,
            AttributeError,
            TypeError,
            KeyError,
            EOFError,
            RuntimeError,
            RecursionError,
            zipfile.BadZipFile,
        ) as exc:
            raise Failure("packPlatform") from exc

    def verify(self, folder: Path, server_file: Path) -> Path:
        file = self.file
        if file is None:
            current = self.official(self.server, self.target)
            if current != self:
                raise Failure("packChecksum")
            file = folder / self.name
            try:
                releases.receive(self.url, self.size, file)
            except releases.Unavailable as exc:
                raise Failure("github") from exc
            except releases.InvalidRelease as exc:
                raise Failure("packChecksum") from exc
        lock = self._inspect(file)
        # Session.install has already verified the full server archive and its manifest.
        try:
            with tarfile.open(server_file, "r:gz") as tar:
                info = tar.getmember(
                    f"openlaserpi-{self.server.version}/deployment/requirements.txt"
                )
                if not info.isfile() or info.size > 2 * 1024**2:
                    raise Failure("packPlatform")
                body = tar.extractfile(info)
                if body is None:
                    raise Failure("packPlatform")
                with body:
                    if hashlib.sha256(body.read()).hexdigest() != lock:
                        raise Failure("packPlatform")
        except (OSError, KeyError, tarfile.TarError, EOFError) as exc:
            raise Failure("packPlatform") from exc
        return file
