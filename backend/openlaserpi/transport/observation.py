"""Time-limited, read-only GRBL status sampling. No machine-control interface."""

import math
import threading
import time
from dataclasses import dataclass
from typing import Any

from openlaserpi.controllers.grbl import MAX_FRAME, STATUS, Grbl, Report, Transport
from openlaserpi.core import Problem, check, uid
from openlaserpi.transport.readback import Readback

MAX_DURATION = 30.0
INTERVAL = 1.0
STALE = 2.0
RESPONSE_TIMEOUT = 0.9


def idle(report: Report) -> None:
    check(
        report.state == "Idle"
        and report.substate is None
        and not report.pins
        and not report.accessories
        and report.feed in (None, 0)
        and report.spindle in (None, 0),
        "unsafeState",
    )


def unchanged(current: Report, previous: Report) -> None:
    comparable = False
    for axis in ("machine", "work", "offset"):
        a, b = getattr(current, axis), getattr(previous, axis)
        if a is not None and b is not None:
            check(len(a) == len(b) and math.dist(a, b) < 1e-7, "positionChange")
            comparable |= axis != "offset"
    check(comparable, "reportIncomplete")


def public_status(status: Report) -> dict[str, Any]:
    # Never relay unknown firmware fields, network settings or arbitrary strings.
    return {
        "machine": status.machine,
        "work": status.work,
        "offset": status.offset,
        "state": status.state,
        "feed": status.feed,
        "spindle": status.spindle,
    }


@dataclass(frozen=True)
class Sample:
    status: Report
    taken: float
    number: int
    units: str


class Observation:
    """One writer on the serial thread, one reader on the service loop."""

    def __init__(self) -> None:
        self.key = uid()
        self.stop = threading.Event()
        self._lock = threading.Lock()
        self._latest: Sample | None = None

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            latest = self._latest
        age = time.monotonic() - latest.taken if latest else None
        fresh = age is not None and 0 <= age < STALE and not self.stop.is_set()
        return {
            "id": self.key,
            "samples": latest.number if latest else 0,
            "stopping": self.stop.is_set(),
            "age": round(age, 2) if age is not None else None,
            "units": latest.units if latest else None,
            "status": public_status(latest.status) if latest and fresh else None,
        }

    def sample(self, current: Report, units: str, taken: float | None = None) -> None:
        idle(current)
        check(
            units in ("mm", "in") and current.feed == 0 and current.spindle == 0, "reportIncomplete"
        )
        with self._lock:
            last = self._latest
            if last:
                check(units == last.units, "reportIncomplete")
                unchanged(current, last.status)
            self._latest = Sample(
                current,
                time.monotonic() if taken is None else taken,
                1 + last.number if last else 1,
                units,
            )

    def follow(
        self,
        port: Transport,
        adapter: Grbl,
        report: dict[str, Any],
        started: float,
        *,
        readback: Readback | None = None,
    ) -> None:
        check(adapter.family == "grbl", "capability")
        deadline = started + MAX_DURATION
        units = report["units"]
        check(units is not None, "reportIncomplete")
        with self._lock:
            latest = self._latest
        check(latest is not None, "reportIncomplete")
        while not self.stop.wait(min(INTERVAL, max(0, deadline - time.monotonic()))):
            now = time.monotonic()
            if now + RESPONSE_TIMEOUT > deadline:
                break
            if self.stop.is_set():
                break
            check(self.snapshot()["status"] is not None, "timeout")
            # One request at a time. Never catch up on a missed tick with a burst.
            if readback:
                readback.begin(STATUS)
            check(port.write(STATUS) == len(STATUS), "linkLost")
            partial = bytearray()
            for _ in range(16):
                if self.stop.is_set():
                    break
                check(time.monotonic() < now + RESPONSE_TIMEOUT, "timeout")
                chunk = port.readline(MAX_FRAME + 1)
                if readback:
                    readback.received(chunk)
                check(time.monotonic() < now + RESPONSE_TIMEOUT, "timeout")
                partial.extend(chunk)
                check(len(partial) <= MAX_FRAME, "badFrame")
                if not partial.endswith(b"\n"):
                    continue
                raw = bytes(partial)
                partial.clear()
                if readback:
                    readback.complete(raw)
                if raw in (b"\r\n", b"\n"):
                    continue
                check(b"\r" not in raw.removesuffix(b"\r\n"), "badFrame")
                event = adapter.parse(raw)
                event.check_feedback()
                if event.kind != "status":
                    raise Problem(
                        {"reset": "reset", "alarm": "alarm", "error": "controllerError"}.get(
                            event.kind, "badFrame"
                        )
                    )
                # Preserve alarms arriving during cancellation, but never
                # publish a late status as a new sample after stopping.
                if self.stop.is_set():
                    break
                self.sample(event.value, units)
                report.update(status=public_status(event.value), captured=int(time.time()))
                break
            else:
                check(not partial, "badFrame")
                raise Problem("timeout")
        report.update(samples=self.snapshot()["samples"], stopped=self.stop.is_set())
