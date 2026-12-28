"""Receive-only GRBL response handling. No port selection or output authority."""

import math
from collections.abc import Callable

from openlaserpi.controllers.grbl import MAX_FRAME, Event, Grbl
from openlaserpi.core import Problem, check
from openlaserpi.gcode.model import Point

MAX_REPLIES = 32


class Dialogue:
    """One outstanding response. Push messages cannot acknowledge a line."""

    def __init__(self, adapter: Grbl):
        self.adapter = adapter

    def _checked(self, raw: bytes) -> Event:
        check(bool(raw), "timeout")
        event = self.adapter.parse(raw)
        if event.kind in ("error", "alarm", "reset"):
            raise Problem(
                {"error": "controllerError", "alarm": "alarm", "reset": "reset"}[event.kind]
            )
        if event.kind == "message" and event.value == "[MSG:Check Door]":
            raise Problem("door")
        return event

    def _pushed(self, event: Event, held: bool) -> None:
        check(event.kind == "status", "badFrame")
        report = event.value
        if report.state == "Alarm":
            raise Problem("alarm")
        if report.state == "Door" or "D" in report.pins:
            raise Problem("door")
        check(not report.pins, "unsafeState")
        if report.state == "Hold":
            check(held and report.substate in (0, 1), "uncertain")
        else:
            check(report.state in ("Idle", "Run") and report.substate is None, "uncertain")
        if report.state == "Idle":
            check(report.feed in (None, 0) and report.spindle in (None, 0), "uncertain")

    def unsolicited(self, raw: bytes, held: bool) -> None:
        # Never retain an early or duplicate ok for the following command.
        self._pushed(self._checked(raw), held)

    def acknowledge(
        self, read: Callable[[int], bytes], *, held: bool, program_end: bool = False
    ) -> None:
        for _ in range(MAX_REPLIES):
            event = self._checked(read(MAX_FRAME + 1))
            if event.kind == "ack":
                return
            if program_end and event.kind == "message" and event.value == "[MSG:Pgm End]":
                program_end = False
                continue
            self._pushed(event, held)
        raise Problem("timeout")

    def final_status(self, raw: bytes, position: Point) -> None:
        # The caller first receives the dwell acknowledgment and only then
        # requests status. No earlier status is completion evidence.
        event = self._checked(raw)
        check(event.kind == "status", "uncertain")
        report = event.value
        check(
            report.state == "Idle"
            and report.substate is None
            and report.spindle == 0
            and report.feed == 0
            and not report.pins
            and not report.accessories
            and report.machine is not None
            and len(position) == len(report.machine)
            and math.dist(position, report.machine) <= 0.0001,
            "uncertain",
        )
