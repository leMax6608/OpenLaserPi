"""Linux-only acquisition of one enrolled device and its reviewed control method."""

import os
import stat
import sys
import time
from pathlib import Path

import serial

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import check
from openlaserpi.safety.commission import Installation, installed, unique_device
from openlaserpi.safety.gate import Gate, LocalEnable, Panel
from openlaserpi.safety.inputs import Lines
from openlaserpi.safety.local_key import Keyboard, LocalKey
from openlaserpi.transport.serial import acquiring_port, ports


def local_enable(record: Installation) -> LocalEnable:
    if record.panel:
        return Panel(record.stage)
    if record.pins:
        lines = Lines(record.pins)
        try:
            return Gate(lines, record.stage)
        except Exception:
            lines.close()
            raise
    check(record.localKey, "keyUnavailable", 503)
    return LocalKey(Keyboard(record.localKey or ""), record.stage)


def attach(profile: Profile, expected: dict[str, str]) -> serial.Serial:
    """Only call after a fresh, session-bound physical connection request."""
    check(sys.platform == "linux" and profile.protocol == "grbl", "physicalLocked", 403)
    import fcntl
    import termios

    check(unique_device(profile.port, ports()) == expected, "serialReview", 409)
    path = Path(expected["device"])
    with acquiring_port():
        info = path.lstat()
        check(
            stat.S_ISCHR(info.st_mode) and Path(profile.port).resolve(strict=True) == path,
            "serialReview",
            409,
        )
    link = serial.Serial(
        port=None, baudrate=profile.baud, timeout=0.012, write_timeout=0.1, exclusive=True
    )
    try:
        # Some USB bridges can still reset during open. Independent isolation
        # and a local review of this specific machine are required beforehand.
        link.dtr = False
        link.rts = False
        link.port = str(path)
        with acquiring_port():
            link.open()
            fcntl.ioctl(link.fileno(), termios.TIOCEXCL)
        opened = os.fstat(link.fileno())
        check(
            (info.st_dev, info.st_ino, info.st_rdev)
            == (opened.st_dev, opened.st_ino, opened.st_rdev)
            and unique_device(profile.port, ports()) == expected,
            "serialReview",
            409,
        )
        return link
    except Exception:
        link.close()
        raise


class Hardware:
    """Worker-owned resources. No shared serial instance, web path or plugin hook."""

    def __init__(self, record: Installation, profile: Profile):
        self.enable = local_enable(record)
        try:
            expected = record.device(profile, ports())
            self.link = attach(profile, expected)
        except Exception:
            self.enable.close()
            raise
        self.record = record
        self.next_check = 0.0

    def unchanged(self, *, force: bool = False) -> None:
        now = time.monotonic()
        if force or now >= self.next_check:
            check(installed() == self.record, "commissionChanged", 409)
            self.next_check = now + 1.0

    def close(self) -> None:
        try:
            self.link.close()
        finally:
            self.enable.close()
