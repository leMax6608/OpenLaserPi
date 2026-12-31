"""One session-owned, read-only GRBL connection. Never issue control intents."""

import asyncio
import logging
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from typing import TYPE_CHECKING, Any

from openlaserpi.authentication.service import Principal
from openlaserpi.configuration.profiles import Profile
from openlaserpi.controllers import esp32
from openlaserpi.controllers.grbl import Report
from openlaserpi.controllers.qualification import Evidence, stationary
from openlaserpi.core import Problem, check, uid
from openlaserpi.safety import commission
from openlaserpi.transport.grbl_channel import Channel, SerialLink
from openlaserpi.transport.local import attach
from openlaserpi.transport.observation import INTERVAL, STALE, unchanged
from openlaserpi.transport.readback import Readback
from openlaserpi.transport.serial import ports

if TYPE_CHECKING:
    from openlaserpi.machine.owner import Machine

logger = logging.getLogger(__name__)


@contextmanager
def acquire(profile: Profile, expected: dict[str, str]) -> Iterator[SerialLink]:
    with commission.lease():
        link = attach(profile, expected)
        try:
            yield link
        finally:
            link.close()


class Monitor:
    """The worker owns the descriptor. The event loop owns the session and database."""

    def __init__(self, generation: str, owner: str, device: dict[str, str]) -> None:
        self.key = uid()
        self.generation = generation
        self.owner = owner
        self.device = device.copy()
        # A long-lived position stream must not renew old settings evidence.
        self.review_until = time.monotonic() + 300
        self.enrolled = False
        self.homing_lock = False
        self._checks: tuple[str, ...] = ()
        self.stop = threading.Event()
        self._lock = threading.Lock()
        self._evidence: Evidence | None = None
        self._latest: Report | None = None
        self._taken = 0.0
        self._checked = time.monotonic()
        self._count = 0

    def _pulse(self) -> None:
        check(not self.stop.is_set(), "inspectionEnded", 409)
        with self._lock:
            checked = self._checked
        check(time.monotonic() - checked < 3, "timeout", 503)

    def _record(self, evidence: Evidence, report: Report) -> None:
        self._pulse()
        if report.state != evidence.report.state:
            raise Problem("alarm" if report.state == "Alarm" else "unexpectedActivity", 409)
        stationary(report, alarm=evidence.report.state == "Alarm")
        unchanged(report, evidence.report)
        if "WCO" in report.fields:
            check(report.offset == evidence.origin, "positionChange", 409)
        with self._lock:
            self._evidence = evidence
            self._latest = report
            self._taken = time.monotonic()
            self._count += 1

    @staticmethod
    def _findings(evidence: Evidence) -> tuple[str, ...]:
        """Concise hints for the status view. No control decision uses these flags."""
        if evidence.firmware != esp32.BUILD:
            return ()
        try:
            report = esp32.review(evidence.settings, evidence.named)
        except Problem:
            return ("settings",)
        if not report:
            return ("settings",)
        checks = []
        if not esp32.radio_exclusive(evidence.named):
            checks.append("bluetooth" if evidence.named.get("Radio/Mode") == "BT" else "radio")
        if {"espScale", "espFullPower"}.intersection(report["controlIssues"]):
            checks.append("pwm")
        if "espHoming" in report["controlIssues"]:
            checks.append("homing")
        return tuple(checks)

    def stream(self, profile: Profile, expected: dict[str, str], *, settle: float = 2.0) -> None:
        """Only fixed identification queries, followed by one status request per second."""
        try:
            self._pulse()
            with acquire(profile, expected) as link:
                wire = Channel(link, self._pulse, lambda _: None)
                reader = wire.readback = Readback(profile.baud)
                try:
                    self._pulse()
                    evidence = wire.identify(air_setting="survey", settle=settle, monitor=True)
                    self.homing_lock = wire.lock_notice
                    check(evidence.settings.get(13) in (0, 1), "reportIncomplete")
                    self._checks = self._findings(evidence)
                    self._record(evidence, evidence.report)
                    next_scan = time.monotonic() + 5
                    wire.phase = "usbFirstStatus"
                    while not self.stop.wait(INTERVAL):
                        self._pulse()
                        if time.monotonic() >= next_scan:
                            check(
                                commission.unique_device(profile.port, ports()) == expected,
                                "serialReview",
                                409,
                            )
                            next_scan = time.monotonic() + 5
                        check(time.monotonic() - self._taken < STALE, "timeout", 503)
                        self._record(evidence, wire.status())
                except Problem as exc:
                    issue = reader.issue(exc, wire.phase)
                    if issue is exc:
                        raise
                    raise issue from exc
        except (OSError, ValueError) as exc:
            raise Problem("linkLost", 503) from exc

    async def run(
        self, machine: "Machine", who: Principal, device: dict[str, str]
    ) -> dict[str, Any]:
        # A browser refresh or route change must not release the single-owner lock.
        worker = asyncio.create_task(asyncio.to_thread(self.stream, machine.profile, device))
        failure = None
        try:
            while not worker.done():
                who.recheck(machine.db)
                with self._lock:
                    self._checked = time.monotonic()
                await asyncio.wait({worker}, timeout=0.5)
            await asyncio.shield(worker)
        except Problem as exc:
            if not (exc.code == "inspectionEnded" and self.stop.is_set()):
                failure = exc
        except Exception:
            failure = Problem("linkLost", 503)
            logger.warning("USB monitor failed")
        finally:
            self.stop.set()
            # Cancellation never makes the device available before close() returns.
            await asyncio.gather(worker, return_exceptions=True)
            machine.epoch += 1
            if failure:
                machine.diagnostics.monitor_error = {
                    "code": failure.code,
                    "usb": failure.context.get("usb"),
                }
            machine.db.audit(
                who.id, "usb.monitor.end", machine.key, failure.code if failure else "ok"
            )
        return {"ok": failure is None}

    def readings(self) -> Evidence:
        with self._lock:
            check(
                not self.stop.is_set()
                and self._evidence
                and time.monotonic() - self._taken < STALE,
                "inspectionEnded",
                409,
            )
            assert self._evidence is not None
            return self._evidence

    def snapshot(self, viewer: str = "") -> dict[str, Any]:
        with self._lock:
            report, evidence, count = self._latest, self._evidence, self._count
            age = time.monotonic() - self._taken
        stopping = self.stop.is_set()
        fresh = bool(not stopping and report and evidence and 0 <= age < STALE)
        data: dict[str, Any] = {"id": self.key, "samples": count, "stopping": stopping}
        if fresh and report and evidence:
            data.update(
                age=round(age, 2),
                checks=self._checks,
                owner=bool(viewer and self.owner == viewer),
                recent=time.monotonic() < self.review_until,
                enrolled=self.enrolled,
                homingLock=self.homing_lock,
                firmware=evidence.firmware,
                state=report.state,
                units="in" if evidence.settings[13] else "mm",
                machine=report.machine,
                work=report.work,
                feed=report.feed,
                spindle=report.spindle,
            )
        if fresh and report:
            state = "alarm" if report.state == "Alarm" else "monitoring"
        elif stopping:
            state = "disconnecting"
        else:
            state = "unknown" if count else "connecting"
        return {"monitor": data, "state": state, "connected": fresh}
