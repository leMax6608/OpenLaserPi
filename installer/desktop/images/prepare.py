"""Create four local files. The official Imager owns every storage-device decision."""

import contextlib
import hashlib
import http.client
import json
import lzma
import os
import shutil
import stat
import tempfile
import time
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO
from urllib.parse import urlsplit

from openlaserpi import VERSION

from .recipe import BLOCK, MAX_RECIPE, Base, Build, ImageError, Progress, Reader, decode, require


def image_name(arch: str) -> str:
    require(arch in ("arm64", "armhf"))
    return f"openlaserpi-{VERSION}-trixie-{arch}.img.xz"


def recipe_name(arch: str) -> str:
    return image_name(arch).removesuffix(".img.xz") + ".olpi"


IMAGE_NAME = image_name("arm64")
MANIFEST_NAME = "OpenLaserPi.rpi-imager-manifest"
ICON_NAME = "OpenLaserPi.png"
RECIPE_NAME = recipe_name("arm64")
MAX_COMPRESSED = 1400 * BLOCK


def manifest(
    image: Path,
    base: Base,
    raw_size: int,
    raw_hash: str,
    compressed_size: int,
    compressed_hash: str,
    language: str = "en",
) -> dict[str, Any]:
    german = language == "de"
    status = "experimentell" if german else "experimental"
    description = (
        f"{base.bits} Bit · Nur Simulation" if german else f"{base.bits}-bit · Simulation only"
    )
    devices = [
        {"name": device, "description": description, "tags": [tag], "matching_type": "inclusive"}
        for device, tag in base.devices.items()
    ]
    text = (
        f"Raspberry Pi OS Lite ({base.bits} Bit). Richtet den lokalen Simulator beim ersten Start ein."
        if german
        else f"Raspberry Pi OS Lite {base.bits}-bit. Installs the local simulator on first boot."
    )
    return {
        "imager": {"devices": devices},
        "os_list": [
            {
                "name": f"OpenLaserPi {VERSION} ({status})",
                "description": text,
                "icon": image.with_name(ICON_NAME).resolve().as_uri(),
                "url": image.resolve().as_uri(),
                "extract_size": raw_size,
                "extract_sha256": raw_hash,
                "image_download_size": compressed_size,
                "image_download_sha256": compressed_hash,
                "release_date": base.published,
                "init_format": base.init_format,
                "devices": sorted(set(base.devices.values())),
            }
        ],
    }


def local(path: Path, key: str) -> os.stat_result:
    # On Windows, reject UNC shares, device namespace paths and NTFS data streams
    # before even attempting a stat on an address outside the local filesystem.
    if os.name == "nt":
        require(not path.drive.startswith("\\") and ":" not in str(path)[len(path.drive) :], key)
    details = path.lstat()
    require(not stat.S_ISLNK(details.st_mode), key)
    require(not getattr(details, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT, key)
    return details


@contextlib.contextmanager
def regular(path: Path, key: str) -> Iterator[BinaryIO]:
    """Accept an existing regular file only. Never open devices, FIFOs or links."""
    details = local(path, key)
    require(stat.S_ISREG(details.st_mode), key)
    flags = (
        os.O_RDONLY
        | getattr(os, "O_BINARY", 0)
        | getattr(os, "O_NONBLOCK", 0)
        | getattr(os, "O_NOFOLLOW", 0)
    )
    with os.fdopen(os.open(path, flags), "rb") as stream:
        active = os.fstat(stream.fileno())
        require(stat.S_ISREG(active.st_mode) and os.path.samestat(details, active), key)
        yield stream


def checksum(source: Reader) -> str:
    h = hashlib.sha256()
    while block := source.read(BLOCK):
        h.update(block)
    return h.hexdigest()


@dataclass(frozen=True)
class Kit:
    base: Base
    recipe: Path
    digest: str
    server: str
    icon: Path

    @contextlib.contextmanager
    def open(self) -> Iterator[tuple[Build, BinaryIO]]:
        with regular(self.recipe, "imageRecipeError") as stream:
            require(0 < os.fstat(stream.fileno()).st_size <= MAX_RECIPE)
            require(checksum(stream) == self.digest)
            stream.seek(0)
            yield Build.read(stream, self.base, self.server), stream


class DownloadPolicy(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        address = urlsplit(newurl)
        require(
            address.scheme == "https" and address.netloc == "downloads.raspberrypi.com",
            "imageNetworkError",
        )
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def copy_checked(
    source: BinaryIO, dest: BinaryIO | None, size: int, wanted: str, stage: str, progress: Progress
) -> None:
    checksum = hashlib.sha256()
    start = time.monotonic()
    total = 0
    while total < size:
        if stage == "imageDownload":
            require(time.monotonic() - start <= 3600, "imageNetworkError")
        progress(stage, 2 + 27 * total // size)
        block = source.read(min(BLOCK, size - total))
        require(block, "imageSourceError")
        total += len(block)
        checksum.update(block)
        if dest is not None:
            require(dest.write(block) == len(block), "imageStorageError")
    require(not source.read(1) and checksum.hexdigest() == wanted, "imageSourceError")


def download(base: Base, dest: BinaryIO, progress: Progress) -> None:
    try:
        # Only the OS URL pinned in the verified distribution is requested.
        with urllib.request.build_opener(DownloadPolicy()).open(base.url, timeout=20) as response:
            require(response.status == 200, "imageNetworkError")
            length = response.headers.get("Content-Length")
            require(length in (None, str(base.size)), "imageSourceError")
            copy_checked(response, dest, base.size, base.sha256, "imageDownload", progress)
    except (OSError, http.client.HTTPException) as exc:
        if isinstance(exc, OSError) and exc.errno == 28:
            raise ImageError("imageStorageError") from exc
        raise ImageError("imageNetworkError") from exc


@contextlib.contextmanager
def operating_system(
    base: Base, source: Path | None, work: Path, progress: Progress
) -> Iterator[Reader]:
    with tempfile.TemporaryFile(dir=work) as copy:
        if source is None:
            progress("imageDownload", 2)
            download(base, copy, progress)
        else:
            progress("imageCheckSource", 2)
            with regular(source, "imageSourceError") as file:
                size = os.fstat(file.fileno()).st_size
                if size == base.extract_size:
                    copy_checked(
                        file, None, size, base.extract_sha256, "imageCheckSource", progress
                    )
                    file.seek(0)
                    yield file
                    return
                require(size == base.size, "imageSourceError")
                copy_checked(file, copy, size, base.sha256, "imageCheckSource", progress)
        # Compressed bytes are verified in a private file *before* entering liblzma.
        copy.seek(0)
        with lzma.open(copy, "rb", format=lzma.FORMAT_XZ) as raw:
            yield raw


def verify(image: Path, plan: Build, progress: Progress) -> str:
    verified = hashlib.sha256()
    total = 0
    with regular(image, "imageStorageError") as source:
        require(0 < os.fstat(source.fileno()).st_size <= MAX_COMPRESSED, "imageStorageError")
        with lzma.open(source, "rb", format=lzma.FORMAT_XZ) as raw:
            while block := raw.read(BLOCK):
                verified.update(block)
                total += len(block)
                require(total <= plan.size, "imageStorageError")
                progress("imageCheckOutput", 78 + 18 * total // plan.size)
        require(total == plan.size and verified.hexdigest() == plan.digest, "imageStorageError")
        progress("imageCheckOutput", 97)
        source.seek(0)
        return checksum(source)


def create_folder(directory: Path) -> Path:
    require(stat.S_ISDIR(local(directory, "imageStorageError").st_mode), "imageStorageError")
    parent = directory.resolve(strict=True)
    require(shutil.disk_usage(parent).free >= 2 * 1024 * BLOCK, "imageSpaceError")
    for number in range(1, 101):
        folder = parent / f"OpenLaserPi-{VERSION}{f'-{number}' if number > 1 else ''}"
        try:
            folder.mkdir(mode=0o700)
            return folder
        except FileExistsError:
            continue
    raise ImageError("imageStorageError")


def ignore(stage: str, percent: int) -> None:
    pass


def prepare(
    kit: Kit,
    directory: Path,
    source: Path | None = None,
    language: str = "en",
    progress: Progress = ignore,
) -> Path:
    """Return a local manifest. A failed operation removes only files it created."""
    written: list[Path] = []
    folder = None
    finished = False

    def new(file: Path) -> BinaryIO:
        stream = file.open("xb")
        written.append(file)
        return stream

    try:
        progress("imageCheckKit", 0)
        with kit.open() as (plan, recipe):
            folder = create_folder(directory)
            image = folder / image_name(plan.system.arch)
            with operating_system(kit.base, source, folder, progress) as raw, new(image) as file:
                with lzma.open(file, "wb", format=lzma.FORMAT_XZ, preset=1) as output:

                    def report(stage: str, percent: int) -> None:
                        require(file.tell() <= MAX_COMPRESSED, "imageStorageError")
                        progress(stage, percent)

                    decode(plan, raw, recipe, output, report)
                file.flush()
                os.fsync(file.fileno())
            digest = verify(image, plan, progress)
            progress("imageCheckOutput", 98)
            with new(folder / (image.name + ".sha256")) as stream:
                stream.write(f"{digest}  {image.name}\n".encode("ascii"))
            with regular(kit.icon, "imageRecipeError") as icon, new(folder / ICON_NAME) as out:
                data = icon.read(BLOCK)
                require(data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) < BLOCK)
                out.write(data)
            info = manifest(
                image, plan.system, plan.size, plan.digest, image.stat().st_size, digest, language
            )
            repo = folder / MANIFEST_NAME
            with new(repo) as f:
                f.write((json.dumps(info, indent=2) + "\n").encode("utf-8"))
            progress("imageReady", 100)
            finished = True
            return repo
    except (lzma.LZMAError, EOFError) as exc:
        raise ImageError("imageSourceError") from exc
    except OSError as exc:
        raise ImageError("imageStorageError") from exc
    finally:
        if not finished and folder is not None:
            for path in reversed(written):
                with contextlib.suppress(OSError):
                    path.unlink()
            with contextlib.suppress(OSError):
                folder.rmdir()
