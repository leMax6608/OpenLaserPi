"""Read local intent from a dedicated USB key on the server.

This is evidence of a recent local action. It cannot measure laser power, an
enclosure, a switch or an emergency stop. Never invent states for these inputs.
"""

import ctypes
import os
import platform
import re
import stat
import struct
import sys
import time
from pathlib import Path
from typing import Protocol

from openlaserpi.core import Problem, check, compact_json, digest
from openlaserpi.safety.gate import MAX_GAP_NS, MAX_PRESS_NS, MIN_PRESS_NS, VALID_NS, Mode
from openlaserpi.safety.inputs import Levels, _ioctl

# linux/input.h, linux/input-event-codes.h. The event timeval uses the
# native long size, including 32-bit armhf. Only keyboard events are read.
EVENT = struct.Struct("@llHHi")
KEYS = (1 << 66) | (1 << 1)  # F8 and Esc
KEY_MASK_BYTES = 16
DEVICE_ID = 0x80084502
SET_CLOCK = 0x400445A0
SET_MASK = 0x40104593
KEY_BITS = 0x80104521
KEY_STATE = 0x80104518
BATCH = 64


def identify(event: Path) -> str:
    """Bind the physical USB path and identity, never an unstable event number."""
    device = (event / "device").resolve(strict=True)
    check(
        re.fullmatch(r"event[0-9]+", event.name)
        and device.is_relative_to("/sys/devices")
        and any(re.fullmatch(r"usb[0-9]+", part) for part in device.parts)
        and re.fullmatch(r"input[0-9]+", device.name)
        and (device / "id/bustype").read_text().strip() == "0003",
        "keyUnavailable",
        503,
    )
    names = ("name", "phys", "uniq", "id/vendor", "id/product", "id/version")
    values = [(device / name).read_text().strip() for name in names]
    # HID instance numbers (....0001) and input/event numbers change at
    # enumeration. Bind the physical interface, including its USB port chain.
    interface = next(
        (p for p in device.parents if re.fullmatch(r"[0-9]+-[0-9.]+:[0-9.]+", p.name)),
        None,
    )
    check(interface is not None, "keyUnavailable", 503)
    return digest(compact_json([str(interface), *values]))


def devices() -> dict[str, Path]:
    """Inventory uses sysfs metadata only. It never opens an input device."""
    found: dict[str, Path] = {}
    seen: set[str] = set()
    for entry in Path("/sys/class/input").glob("event*"):
        try:
            words = (entry / "device/capabilities/key").read_text().split()
            # Sysfs prints machine words separated by spaces, with no zero padding.
            # A 32-bit process may run on a 64-bit kernel. The open descriptor
            # is subsequently checked with EVIOCGBIT on either ABI.
            if not any(
                sum(int(word, 16) << (width * index) for index, word in enumerate(reversed(words)))
                & KEYS
                == KEYS
                for width in (32, 64)
            ):
                continue
            fingerprint = identify(entry)
            if fingerprint in seen:
                found.pop(fingerprint, None)
                continue
            seen.add(fingerprint)
            found[fingerprint] = entry
        except (OSError, ValueError, Problem):
            continue
    return found


def check_access(fingerprint: str) -> None:
    """Check the selected input's identity and ACL without reading any events."""
    entry = devices().get(fingerprint)
    if entry is None:
        raise Problem("keyUnavailable", 409)
    path = Path("/dev/input") / entry.name
    try:
        info = path.lstat()
        check(
            stat.S_ISCHR(info.st_mode)
            and (entry / "dev").read_text().strip()
            == f"{os.major(info.st_rdev)}:{os.minor(info.st_rdev)}"
            and identify(entry) == fingerprint,
            "keyUnavailable",
            409,
        )
        check(os.access(path, os.R_OK), "keyAccess", 409)
    except (OSError, ValueError) as exc:
        raise Problem("keyUnavailable", 409) from exc


def _enable_filter(fd: int, kind: int, mask: int) -> None:
    data = ctypes.create_string_buffer(mask.to_bytes(KEY_MASK_BYTES, "little"), KEY_MASK_BYTES)
    arg = bytearray(struct.pack("=IIQ", kind, KEY_MASK_BYTES, ctypes.addressof(data)))
    _ioctl(fd, SET_MASK, arg)


def _bits(fd: int, command: int) -> int:
    buf = bytearray(KEY_MASK_BYTES)
    _ioctl(fd, command, buf)
    return int.from_bytes(buf, "little") & KEYS


class KeyReader(Protocol):
    def events(self) -> bytes: ...
    def close(self) -> None: ...


class Keyboard:
    def __init__(self, fingerprint: str):
        self.fd = -1
        check(
            sys.platform == "linux"
            and sys.byteorder == "little"
            and platform.machine() in ("armv7l", "armv8l", "aarch64", "x86_64"),
            "keyUnavailable",
            503,
        )
        try:
            selected = devices().get(fingerprint)
            check(selected, "keyUnavailable", 503)
            assert selected is not None
            self.fd = os.open(
                "/dev/input/" + selected.name,
                os.O_RDONLY | os.O_NONBLOCK | os.O_CLOEXEC | os.O_NOFOLLOW,
            )
            info = os.fstat(self.fd)
            check(
                stat.S_ISCHR(info.st_mode)
                and (selected / "dev").read_text().strip()
                == f"{os.major(info.st_rdev)}:{os.minor(info.st_rdev)}"
                and identify(selected) == fingerprint,
                "keyUnavailable",
                503,
            )
            identity = bytearray(8)
            _ioctl(self.fd, DEVICE_ID, identity)
            check(
                struct.unpack("=4H", identity)[0] == 3 and _bits(self.fd, KEY_BITS) == KEYS,
                "keyUnavailable",
                503,
            )
            _ioctl(self.fd, SET_CLOCK, bytearray(struct.pack("=i", time.CLOCK_MONOTONIC)))
            # EV_SYN's mask selects event types, EV_KEY's mask selects key codes.
            _enable_filter(self.fd, 0, (1 << 0) | (1 << 1))
            _enable_filter(self.fd, 1, KEYS)
            check(not _bits(self.fd, KEY_STATE) and not self.events(), "keyUnavailable", 503)
        except (ValueError, OSError, Problem) as exc:
            self.close()
            raise Problem("keyUnavailable", 503) from exc

    def events(self) -> bytes:
        try:
            data = os.read(self.fd, EVENT.size * BATCH)
            check(
                0 < len(data) < EVENT.size * BATCH and len(data) % EVENT.size == 0, "keyLost", 503
            )
            return data
        except BlockingIOError:
            return b""
        except OSError as exc:
            raise Problem("keyLost", 503) from exc

    def close(self) -> None:
        if self.fd >= 0:
            fd, self.fd = self.fd, -1
            os.close(fd)


class LocalKey:
    levels: Levels | None = None

    def __init__(self, reader: KeyReader, stage: Mode):
        self.reader = reader
        self.stage = stage
        self.generation = 0
        self.connected = False
        self.referenced = False
        self.down = 0
        self.press: tuple[int, int] | None = None
        self.stamp = time.monotonic_ns()
        self.latest = self.stamp
        self.tripped = False

    def poll(self, active: Mode | None = None) -> None:
        check(not self.tripped, "keyLost", 503)
        try:
            events = self.reader.events()
            now = time.monotonic_ns()
            check(0 <= now - self.stamp <= MAX_GAP_NS, "localStale", 503)
            check(
                len(events) % EVENT.size == 0 and len(events) < BATCH * EVENT.size,
                "keyLost",
                503,
            )
            if active == "laser":
                check(self.stage == "laser" and self.referenced, "isolateFirst", 409)
            for seconds, micros, kind, key, value in EVENT.iter_unpack(events):
                when = seconds * 1_000_000_000 + micros * 1000
                check(self.latest <= when <= now and 0 <= micros < 1_000_000, "keyLost", 503)
                self.latest = when
                if kind == 0:
                    check(key == 0, "keyLost", 503)  # Includes SYN_DROPPED.
                    continue
                check(kind == 1 and key in (1, 66), "keyLost", 503)
                check(key != 1, "localStop", 409)
                check(self.connected, "keyUnavailable", 409)
                self.press = None
                if value == 1:
                    check(not self.down, "keyLost", 503)
                    self.down = when
                elif value == 0:
                    check(self.down, "keyLost", 503)
                    if MIN_PRESS_NS <= when - self.down <= MAX_PRESS_NS:
                        self.press = self.down, when
                    self.down = 0
                else:
                    # Only a complete, fresh press and release is a request.
                    check(value == 2 and self.down, "keyLost", 503)
            self.stamp = now
        except Exception:
            self.tripped = True
            self.press = None
            raise

    def valid(self, after: int) -> bool:
        return bool(
            not self.tripped
            and self.press
            and self.press[0] > after
            and 0 <= time.monotonic_ns() - self.press[1] < VALID_NS
        )

    def expires(self, after: int) -> int:
        return self.press[1] + VALID_NS if self.press and self.valid(after) else 0

    def consume(self, mode: Mode, after: int, generation: int) -> None:
        self.poll(mode)
        check(self.connected and self.generation == generation, "changedState", 409)
        check(self.valid(after), "localConfirm", 409)
        self.press = None

    def close(self) -> None:
        self.press = None
        self.tripped = True
        self.connected = False
        self.reader.close()
