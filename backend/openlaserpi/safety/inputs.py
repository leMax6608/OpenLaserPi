"""Linux GPIO character-device v2 observer. No output or pin test interface."""

import os
import platform
import stat
import struct
import sys
from dataclasses import dataclass
from typing import Protocol

from openlaserpi.core import Problem, check
from openlaserpi.safety.commission import Pins

# linux/gpio.h. The CI probe also checks these sizes, offsets and ioctl numbers
# against the installed Linux headers. Restrict use to the reviewed Linux ABIs.
CHIP_INFO = struct.Struct("=32s32sI")
REQUEST = struct.Struct("=64I32sQ264xII20xi")
VALUES = struct.Struct("=QQ")
EVENT = struct.Struct("=QIIII24x")
GET_INFO = 0x8044B401
GET_LINES = 0xC250B407
GET_VALUES = 0xC010B40E
FLAGS = (1 << 2) | (1 << 4) | (1 << 5) | (1 << 10)  # input, both edges, no bias
BATCH = 64


@dataclass(frozen=True, slots=True)
class Edge:
    index: int
    high: bool
    time_ns: int


@dataclass(frozen=True, slots=True)
class Levels:
    protection: bool
    enable: bool
    isolated: bool
    armed: bool
    confirm: bool
    datum: bool = False

    @property
    def mode(self) -> str | None:
        if self.isolated == self.armed:
            return None
        return "motion" if self.isolated else "laser"


class Inputs(Protocol):
    def sample(self) -> tuple[Levels, tuple[Edge, ...]]: ...
    def close(self) -> None: ...


def request(pins: Pins) -> bytearray:
    offsets = pins.offsets
    return bytearray(
        REQUEST.pack(
            *offsets,
            *(0 for _ in range(64 - len(offsets))),
            b"openlaserpi-monitor",
            FLAGS,
            len(offsets),
            BATCH,
            -1,
        )
    )


def _ioctl(fd: int, command: int, buf: bytearray) -> None:
    import fcntl

    fcntl.ioctl(fd, command, buf, True)


class Lines:
    def __init__(self, pins: Pins):
        self.offsets = pins.offsets
        self.seq = 0
        self.fd = -1
        check(
            sys.platform == "linux"
            and sys.byteorder == "little"
            and platform.machine() in ("armv7l", "armv8l", "aarch64", "x86_64"),
            "gpioUnavailable",
            503,
        )
        try:
            chip = os.open("/dev/" + pins.chip, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
            try:
                check(stat.S_ISCHR(os.fstat(chip).st_mode), "gpioUnavailable", 503)
                buf = bytearray(CHIP_INFO.size)
                _ioctl(chip, GET_INFO, buf)
                name, label, count = CHIP_INFO.unpack(buf)
                check(
                    name.rstrip(b"\0") == pins.chip.encode()
                    and label.rstrip(b"\0") == pins.label.encode()
                    and max(self.offsets) < count,
                    "gpioUnavailable",
                    503,
                )
                buf = request(pins)
                _ioctl(chip, GET_LINES, buf)
                self.fd = REQUEST.unpack(buf)[-1]
                check(self.fd >= 0, "gpioUnavailable", 503)
                os.set_inheritable(self.fd, False)
                os.set_blocking(self.fd, False)
            finally:
                os.close(chip)
        except (OSError, ValueError, Problem) as exc:
            self.close()
            raise Problem("gpioUnavailable", 503) from exc

    def sample(self) -> tuple[Levels, tuple[Edge, ...]]:
        try:
            try:
                raw = os.read(self.fd, EVENT.size * BATCH)
                check(
                    0 < len(raw) < EVENT.size * BATCH and len(raw) % EVENT.size == 0,
                    "gpioLost",
                    503,
                )
            except BlockingIOError:
                raw = b""
            changes = []
            for timestamp, kind, offset, seq, _ in EVENT.iter_unpack(raw):
                check(seq == self.seq + 1 and kind in (1, 2), "gpioLost", 503)
                self.seq = seq
                changes.append(Edge(self.offsets.index(offset), kind == 1, timestamp))
            mask = (1 << len(self.offsets)) - 1
            buf = bytearray(VALUES.pack(0, mask))
            _ioctl(self.fd, GET_VALUES, buf)
            bits, selected = VALUES.unpack(buf)
            check(selected == mask and not (bits & ~mask), "gpioLost", 503)
            return Levels(*(bool(bits & (1 << i)) for i in range(len(self.offsets)))), tuple(
                changes
            )
        except (OSError, ValueError) as exc:
            raise Problem("gpioLost", 503) from exc

    def close(self) -> None:
        if self.fd >= 0:
            fd, self.fd = self.fd, -1
            os.close(fd)
