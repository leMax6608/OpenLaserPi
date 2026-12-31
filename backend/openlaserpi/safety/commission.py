"""Local installation record. Nothing in the API, database or backups can install it."""

import os
import re
import stat
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Literal

from pydantic import (
    ConfigDict,
    Field,
    StrictInt,
    StringConstraints,
    ValidationError,
    model_validator,
)

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Model, Problem, check, compact_json, digest

LOCATION = Path("/etc/openlaserpi/commission.json")
Fingerprint = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Channel = Annotated[StrictInt, Field(ge=0, le=1023)]
Coordinate = Annotated[float, Field(ge=-5000, le=5000)]


class Fixed(Model):
    model_config = ConfigDict(frozen=True, strict=True)


class Pins(Fixed):
    """Linux line offsets on one named chip. Each signal must be physically distinct."""

    chip: str = Field(pattern=r"^gpiochip[0-9]{1,3}$")
    label: str = Field(pattern=r"^[ -~]{1,31}$")
    protection: Channel
    enable: Channel
    isolated: Channel
    armed: Channel
    confirm: Channel
    datum: Channel | None = None

    @property
    def offsets(self) -> tuple[int, ...]:
        required = (self.protection, self.enable, self.isolated, self.armed, self.confirm)
        return required + ((self.datum,) if self.datum is not None else ())

    @model_validator(mode="after")
    def unique(self):
        if len(set(self.offsets)) != len(self.offsets):
            raise ValueError("A hardware channel cannot serve two purposes")
        return self


class Installation(Fixed):
    version: StrictInt = Field(ge=1, le=1)
    stage: Literal["motion", "laser"]
    profileId: str = Field(pattern=r"^[0-9a-f]{32}$")
    # New even when the profile and physical device have not changed. A
    # completed frame is evidence for just one motion-to-laser review.
    reviewId: str = Field(pattern=r"^[0-9a-f]{32}$")
    revision: StrictInt = Field(ge=1)
    profileDigest: Fingerprint
    usbDigest: Fingerprint
    settingsDigest: Fingerprint
    pins: Pins | None = None
    localKey: Fingerprint | None = None
    # Keep existing hardware receipts and motion bindings byte-for-byte stable.
    panel: bool = Field(default=False, exclude_if=lambda value: not value)
    reference: Literal["home", "fixture"]
    # Machine coordinates of the lower left of the reviewed rectangular envelope.
    minX: Coordinate
    minY: Coordinate

    @model_validator(mode="after")
    def consistent(self):
        if sum((self.pins is not None, self.localKey is not None, self.panel)) != 1:
            raise ValueError("Choose exactly one control method")
        if self.panel and self.reference != "home":
            raise ValueError("Browser control requires verified XY homing")
        if (self.reference == "fixture") != bool(self.pins and self.pins.datum is not None):
            raise ValueError("A fixed XY registration requires a separate datum input")
        if self.reference == "fixture" and (self.minX or self.minY):
            raise ValueError("The fixed XY datum is the lower left of the envelope")
        return self

    def bind(self, key: str, revision: int, profile: Profile) -> None:
        check(
            key == self.profileId
            and revision == self.revision
            and self.profileDigest == identity(profile),
            "commissionChanged",
            409,
        )
        capabilities = profile.capabilities
        check(
            profile.protocol == "grbl"
            and re.fullmatch(r"1\.1[a-z]?\.[0-9]{1,8}", profile.firmware)
            and profile.variant
            and profile.module
            and profile.axes == "XY"
            and not capabilities.rotary
            and profile.origin == "bottom-left"
            and profile.xDirection == profile.yDirection == 1
            and profile.width
            and profile.height
            and profile.maxPower
            and profile.maxFeed
            and profile.port
            and (
                self.pins is None
                or capabilities.door
                and capabilities.localEnable
                and capabilities.emergencyStop
            )
            and (self.reference == "home") == capabilities.homing
            and (not capabilities.homing or capabilities.limits),
            "commissionProfile",
            409,
        )

    def device(self, profile: Profile, ports: list[dict[str, str]]) -> dict[str, str]:
        chosen = unique_device(profile.port, ports)
        check(self.usbDigest == usb(chosen), "serialReview", 409)
        return chosen

    @property
    def method(self) -> Literal["key", "gpio", "panel"]:
        if self.panel:
            return "panel"
        return "key" if self.localKey else "gpio"

    def receipt(self) -> str:
        """Identify the exact local record, including the reviewed stage."""
        return digest(compact_json(self.model_dump()))

    def binding(self) -> str:
        """Bind the physical motion check to the complete setup except its stage."""
        return digest(compact_json(self.model_dump(exclude={"stage"})))


def identity(profile: Profile) -> str:
    return digest(compact_json(profile.model_dump()))


def usb(device: dict[str, str]) -> str:
    check(
        re.fullmatch(r"/dev/tty(?:ACM|USB)[0-9]{1,4}", device.get("device", "")),
        "serialReview",
        409,
    )
    location = device.get("usb", "")
    check(
        re.fullmatch(r"[0-9]{1,5}:[0-9]{1,5}:[0-9]+-[0-9]+(?:\.[0-9]+)*(?::[0-9.]+)?", location),
        "serialReview",
        409,
    )
    return digest(compact_json([location, device.get("serial", "")]))


PortState = Literal["unselected", "missing", "ambiguous", "unsupported", "detected"]


def inspect_port(path: str, ports: list[dict[str, str]]) -> tuple[PortState, dict[str, str] | None]:
    """Resolve the saved selection without opening a device or choosing a substitute."""
    if not path:
        return "unselected", None
    selected = [p for p in ports if path in (p["device"], p["path"])]
    if not selected:
        return "missing", None
    if len(selected) != 1:
        return "ambiguous", None
    chosen = selected[0]
    try:
        usb(chosen)
    except Problem:
        return "unsupported", None
    if (
        sum(p.get("usb") == chosen["usb"] or p.get("device") == chosen["device"] for p in ports)
        != 1
    ):
        return "ambiguous", None
    return "detected", chosen


def unique_device(path: str, ports: list[dict[str, str]]) -> dict[str, str]:
    _, device = inspect_port(path, ports)
    if device is None:
        raise Problem("serialReview", 409)
    return device


def replacement_ports(ports: list[dict[str, str]]) -> list[dict[str, str]]:
    """Offer unique USB paths for an explicit profile edit, without issuing tickets."""
    choices = []
    for candidate in ports[:24]:
        path = candidate["path"]
        if not (
            path == candidate["device"]
            or re.fullmatch(r"/dev/serial/by-id/[^./\x00-\x20\x7f][^/\x00-\x20\x7f]{0,231}", path)
        ):
            continue
        if inspect_port(path, ports)[1] is candidate:
            choices.append({"path": path, "description": candidate.get("description", "")[:120]})
    return choices


def settings_digest(settings: dict[int, float], named: dict[str, str] | None = None) -> str:
    numbers = [(key, float(settings[key])) for key in sorted(settings)]
    return digest(compact_json([numbers, sorted(named.items())] if named else numbers))


def _trusted(info: os.stat_result, directory: bool = False) -> None:
    predicate = stat.S_ISDIR if directory else stat.S_ISREG
    check(
        predicate(info.st_mode)
        and info.st_uid == 0
        and not info.st_mode & 0o022
        and (directory or info.st_nlink == 1 and 0 < info.st_size <= 8192),
        "commissionFile",
        403,
    )


@contextmanager
def lease() -> Iterator[None]:
    """Prevent replacement by the local installer while a worker owns the link."""
    check(sys.platform == "linux", "physicalLocked", 403)
    import fcntl

    try:
        fd = os.open(LOCATION.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except OSError as exc:
        raise Problem("commissionFile", 403) from exc
    try:
        _trusted(os.fstat(fd), True)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise Problem("unsafeState", 409) from exc
        yield
    finally:
        os.close(fd)


def installed() -> Installation:
    """Read from a fixed, root-controlled location. No other path is accepted."""
    check(sys.platform == "linux", "physicalLocked", 403)
    try:
        for directory in LOCATION.parents:
            _trusted(directory.lstat(), True)
        fd = os.open(LOCATION, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
        try:
            before = os.fstat(fd)
            _trusted(before)
            data = os.read(fd, 8193)
            after = os.fstat(fd)
            check(
                len(data) == before.st_size
                and before.st_mtime_ns == after.st_mtime_ns
                and before.st_ctime_ns == after.st_ctime_ns,
                "commissionFile",
                403,
            )
        finally:
            os.close(fd)
        try:
            return Installation.model_validate_json(data)
        except ValidationError as exc:
            # The unreleased, fingerprint-based browser mode cannot be
            # upgraded to role-wide access. Recognize it for removal only.
            errors = exc.errors(include_url=False)
            if len(errors) == 1 and errors[0]["loc"] == ("panel",):
                old = errors[0].get("input")
                if isinstance(old, str) and re.fullmatch(r"[a-f0-9]{64}", old):
                    import json

                    obj = json.loads(data)
                    if isinstance(obj, dict) and obj.get("panel") == old:
                        Installation.model_validate({**obj, "panel": True})
                        raise Problem("legacyPanel", 403) from None
            raise
    except FileNotFoundError as exc:
        raise Problem("physicalLocked", 403) from exc
    except (OSError, ValueError, ValidationError) as exc:
        raise Problem("commissionFile", 403) from exc
