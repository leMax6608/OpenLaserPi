"""Build and consume the small version-bound changes shipped with Setup.

The input OS always comes from Raspberry Pi or from the local user. A recipe
contains a fixed header followed by one length-prefixed difference per block.
Unchanged blocks cost four bytes. No names, executable scripts or filesystem
operations are interpreted by the decoder.
"""

import hashlib
import re
import struct
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from typing import BinaryIO, Protocol

from openlaserpi import VERSION

BLOCK = 1024**2
MAX_RECIPE = 160 * BLOCK
MAX_EXTRA = 3072 * BLOCK
HEADER = struct.Struct("<8s48sQQ32s32s32s32s")
LENGTH = struct.Struct("<I")
MAGIC = b"OLPIMG01"
Progress = Callable[[str, int], None]


class Reader(Protocol):
    def read(self, size: int, /) -> bytes: ...


class Writer(Protocol):
    def write(self, data: bytes, /) -> int: ...


class ImageError(ValueError):
    """Only these message keys reach the user, never local file names or URLs."""


def require(condition: object, key: str = "imageRecipeError") -> None:
    if not condition:
        raise ImageError(key)


@dataclass(frozen=True)
class Base:
    name: str
    published: str
    url: str
    size: int
    sha256: str
    extract_size: int
    extract_sha256: str
    init_format: str
    devices: dict[str, str]

    @property
    def arch(self) -> str:
        return "armhf" if "/raspios_lite_armhf/" in self.url else "arm64"

    @property
    def bits(self) -> int:
        return 32 if self.arch == "armhf" else 64

    def __post_init__(self) -> None:
        require(
            re.fullmatch(
                r"https://downloads\.raspberrypi\.com/raspios_lite_arm(?:hf|64)/images/[a-zA-Z0-9._/-]+\.img\.xz",
                self.url,
            )
        )
        require(".." not in self.url and self.init_format == "cloudinit-rpi")
        require(0 < self.size <= 1024 * BLOCK and 0 < self.extract_size <= 6144 * BLOCK)
        require(re.fullmatch(r"\d{4}-\d{2}-\d{2}", self.published))
        require(self.name == f"Raspberry Pi OS Lite ({self.bits}-bit)")
        allowed = {f"pi{n}-{self.bits}bit" for n in range(2 if self.bits == 32 else 3, 6)}
        require(self.devices and set(self.devices.values()) <= allowed)
        require(self.url.endswith(f"-{self.arch}-lite.img.xz"))
        for digest in (self.sha256, self.extract_sha256):
            require(re.fullmatch(r"[a-f0-9]{64}", digest))


@dataclass(frozen=True)
class Build:
    system: Base
    server: str
    wheels: str
    size: int
    digest: str

    def __post_init__(self) -> None:
        require(self.system.extract_size <= self.size <= self.system.extract_size + MAX_EXTRA)
        for value in (self.server, self.wheels, self.digest):
            require(re.fullmatch(r"[a-f0-9]{64}", value))

    def header(self) -> bytes:
        return HEADER.pack(
            MAGIC,
            VERSION.encode("ascii"),
            self.system.extract_size,
            self.size,
            bytes.fromhex(self.system.extract_sha256),
            bytes.fromhex(self.server),
            bytes.fromhex(self.wheels),
            bytes.fromhex(self.digest),
        )

    @classmethod
    def read(cls, stream: Reader, system: Base, server: str) -> "Build":
        header = exact(stream, HEADER.size)
        _, _, _, size, _, _, wheels, digest = HEADER.unpack(header)
        plan = cls(system, server, wheels.hex(), size, digest.hex())
        require(plan.header() == header)
        return plan


def exact(stream: Reader, count: int, key: str = "imageRecipeError") -> bytes:
    block = stream.read(count)
    require(len(block) == count, key)
    return block


def difference(left: bytes, right: bytes) -> bytes:
    """Reversible byte differences, with zero padding for the new partition space."""
    if not left:
        return right
    value = int.from_bytes(left, "little") ^ int.from_bytes(right, "little")
    return value.to_bytes(len(right), "little")


def encode(plan: Build, source: Reader, image: Reader, output: BinaryIO) -> None:
    """Only the Linux builder produces recipes, from two verified image streams."""
    output.write(plan.header())
    before = hashlib.sha256()
    after = hashlib.sha256()
    for pos in range(0, plan.size, BLOCK):
        width = min(plan.size - pos, BLOCK)
        base = exact(source, max(0, min(width, plan.system.extract_size - pos)))
        part = exact(image, width)
        before.update(base)
        after.update(part)
        if part == base or (not base and not part.strip(b"\0")):
            output.write(LENGTH.pack(0))
            continue
        data = zlib.compress(difference(base, part), 1)
        require(0 < len(data) <= BLOCK + 1024)
        output.write(LENGTH.pack(len(data)))
        output.write(data)
        require(output.tell() <= MAX_RECIPE)
    require(not source.read(1) and not image.read(1))
    require(before.hexdigest() == plan.system.extract_sha256)
    require(after.hexdigest() == plan.digest)


def decode_part(recipe: Reader, base: bytes, width: int) -> bytes:
    (length,) = LENGTH.unpack(exact(recipe, LENGTH.size))
    require(length <= BLOCK + 1024)
    if not length:
        return base.ljust(width, b"\0")
    decoder = zlib.decompressobj()
    try:
        change = decoder.decompress(exact(recipe, length), width + 1)
    except zlib.error as exc:
        raise ImageError("imageRecipeError") from exc
    require(
        len(change) == width
        and decoder.eof
        and not decoder.unused_data
        and not decoder.unconsumed_tail
    )
    return difference(base, change)


def decode(plan: Build, source: Reader, recipe: Reader, output: Writer, progress: Progress) -> None:
    """The recipe stream is already verified and positioned after the header."""
    before = hashlib.sha256()
    after = hashlib.sha256()
    for pos in range(0, plan.size, BLOCK):
        progress("imageAssemble", 30 + 48 * pos // plan.size)
        width = min(plan.size - pos, BLOCK)
        base = exact(source, max(0, min(width, plan.system.extract_size - pos)), "imageSourceError")
        before.update(base)
        block = decode_part(recipe, base, width)
        after.update(block)
        require(output.write(block) == width, "imageStorageError")
    require(
        not source.read(1) and before.hexdigest() == plan.system.extract_sha256, "imageSourceError"
    )
    require(not recipe.read(1) and after.hexdigest() == plan.digest)
