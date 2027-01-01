"""Produce a short-lived review for a local administrator. Never install it here."""

import os
import tempfile
import time
from pathlib import Path
from typing import Any

from pydantic import Field, StrictInt

from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers.qualification import Evidence, verified_window
from openlaserpi.core import Model, Problem, check, digest
from openlaserpi.safety import commission, local_key
from openlaserpi.safety.commission import Installation, settings_digest
from openlaserpi.transport.grbl_channel import Channel
from openlaserpi.transport.local import attach
from openlaserpi.transport.readback import Readback
from openlaserpi.transport.serial import ports

PENDING = "usb-review.json"
MAX_BYTES = 32768


class Candidate(Model):
    """The CLI validates this untrusted request independently before displaying it."""

    created: StrictInt
    record: Installation
    profile: Profile
    settings: dict[int, float] = Field(min_length=1, max_length=96)

    named: dict[str, str] = Field(default_factory=dict, max_length=32)

    def verify(self) -> None:
        record = self.record
        check(0 <= time.time() - self.created < 900, "usbReviewExpired", 409)
        record.bind(record.profileId, record.revision, self.profile)
        verified_window(self.settings, record, self.profile, self.named)
        if record.stage == "laser":
            previous = commission.installed()
            check(
                previous.stage == "motion" and previous.binding() == record.binding(),
                "motionReview",
                409,
            )

    def save(self, root: Path) -> str:
        self.verify()
        content = self.model_dump_json().encode()
        check(len(content) <= MAX_BYTES, "limit")
        folder = root / "private"
        with tempfile.NamedTemporaryFile(dir=folder, delete=False) as out:
            try:
                out.write(content)
                out.flush()
                os.fsync(out.fileno())
                os.replace(out.name, folder / PENDING)
            except Exception:
                Path(out.name).unlink(missing_ok=True)
                raise
        return digest(content)


def available_keys() -> list[dict[str, str]]:
    choices = []
    for fingerprint, path in local_key.devices().items():
        try:
            title = (path / "device/name").read_text().strip()[:90]
            label = "".join(c for c in title if c.isprintable())
            choices.append({"id": fingerprint, "event": path.name, "name": label})
        except (OSError, ValueError):
            continue
    return choices


def measure(
    profile: Profile, expected: dict[str, str], *, status_only: bool = False, survey: bool = False
) -> dict[str, Any]:
    """Surveys are read-only. Control setup can stop the S30 runtime radio."""
    try:
        # Validate a stable USB identity before opening any descriptor.
        fingerprint = commission.usb(expected)
        with commission.lease():
            link = attach(profile, expected)
            try:
                wire = Channel(link, lambda: None, lambda _: None)
                report = wire.readback = Readback(profile.baud)
                try:
                    if status_only:
                        status, shape = wire.read_only_status()
                    else:
                        found = wire.identify(
                            air_setting="survey"
                            if survey
                            else "required"
                            if profile.capabilities.air
                            else "skip"
                        )
                        if not survey:
                            found = wire.prepare_control(found, profile)
                except Problem as exc:
                    issue = report.issue(exc, wire.phase)
                    if issue is exc:
                        raise
                    raise issue from exc
            finally:
                link.close()
        check(expected in ports(), "serialReview", 409)
    except (OSError, ValueError) as exc:
        raise Problem("linkLost", 503) from exc
    if status_only:
        return {"state": status, "shape": shape}
    return measured_values(found, fingerprint)


def measured_values(found: Evidence, fingerprint: str) -> dict[str, Any]:
    """Only controller evidence obtained by our own serial worker can form a proposal."""
    return {
        "firmware": found.firmware,
        "settings": found.settings,
        "settingsDigest": settings_digest(found.settings, found.named),
        "named": found.named,
        "usbDigest": fingerprint,
        "state": found.report.state,
        "position": found.report.machine,
        "origin": found.origin,
    }
