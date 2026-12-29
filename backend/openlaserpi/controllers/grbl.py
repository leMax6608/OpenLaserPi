"""Strict GRBL 1.1 wire parser. No write policy lives in this module."""

import math
import re
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Protocol

from openlaserpi.core import Problem, check

MAX_FRAME = 512
STATUS = b"?"
HOLD = b"!"
RESUME = b"~"
RESET = b"\x18"
DRAIN = b"G4 P0.01\n"


# These are unsolicited state changes. They cannot confirm an inspection,
# acknowledge a line or authorize further commands.
STATE_MESSAGES = {
    "[MSG:Check Door]": "door",
    "[MSG:Check Limits]": "alarm",
    "[MSG:Reset to continue]": "alarm",
    "[MSG:'$H'|'$X' to unlock]": "alarm",
    "[MSG:Caution: Unlocked]": "unsafeState",
    "[MSG:Restoring defaults]": "unsafeState",
    "[MSG:Restoring spindle]": "unsafeState",
    "[MSG:Sleeping]": "unsafeState",
    "[MSG:Enabled]": "unsafeState",
    "[MSG:Disabled]": "unsafeState",
}


class Transport(Protocol):
    def write(self, payload: bytes, /) -> int | None: ...
    def readline(self, size: int, /) -> bytes: ...
    def close(self) -> None: ...


@dataclass(frozen=True)
class Event:
    kind: str
    value: Any = None

    def check_feedback(self) -> None:
        if self.kind == "message" and self.value in STATE_MESSAGES:
            raise Problem(STATE_MESSAGES[self.value])


@dataclass
class Report:
    state: str
    substate: int | None = None
    machine: tuple[float, ...] | None = None
    work: tuple[float, ...] | None = None
    offset: tuple[float, ...] | None = None
    feed: float | None = None
    spindle: float | None = None
    pins: str = ""
    accessories: str | None = None
    fields: dict[str, str] = field(default_factory=dict)


def numbers(value: str, low: int, high: int) -> tuple[float, ...]:
    parts = value.split(",")
    check(low <= len(parts) <= high, "badFrame")
    check(all(re.fullmatch(r"[+-]?(?:\d+\.?\d*|\.\d+)", s) for s in parts), "badFrame")
    result = tuple(map(float, parts))
    check(all(math.isfinite(x) and abs(x) < 1e10 for x in result), "badFrame")
    return result


class FieldIssue(StrEnum):
    """Fixed diagnostic vocabulary. Never use a controller value as a label."""

    STATE = "state"
    FIELD = "field"
    POSITION = "position"
    AXES = "axes"
    COORDINATES = "coordinates"
    OFFSET = "offset"
    RATES = "rates"
    MACHINE = "machine"
    OUTPUT = "output"
    EXTENSION = "extension"


class IdentityIssue(StrEnum):
    VERSION = "version"
    CONTROLLER = "controller"
    OPTIONS = "options"
    VARIABLE = "variable"
    CAPACITY = "capacity"
    ESP_BUILD = "espBuild"


class ReplyProblem(Problem):
    """An existing protocol error with a safe hint for isolated diagnostics."""

    def __init__(self, hint: FieldIssue | IdentityIssue, code: str = "badFrame", status: int = 400):
        super().__init__(code, status)
        self.hint = hint


def status_values(value: str, low: int, high: int, field: FieldIssue) -> tuple[float, ...]:
    try:
        return numbers(value, low, high)
    except Problem as exc:
        if field == FieldIssue.COORDINATES and not low <= value.count(",") + 1 <= high:
            field = FieldIssue.AXES
        raise ReplyProblem(field) from exc


class Grbl:
    family = "grbl"
    max_axes = 3
    states = {"Idle", "Alarm", "Run", "Jog", "Hold", "Door", "Home", "Check", "Sleep"}
    queries: tuple[bytes, ...] = (b"$I\n", b"$$\n", b"$G\n")

    def __init__(self):
        self.offset: tuple[float, ...] | None = None

    def build(self, line: str) -> str:
        match = re.fullmatch(r"\[VER:(1\.1[a-z]?\.\d{1,8})(?::[^\[\]]*)?\]", line)
        return match[1] if match else ""

    def identify(self, lines: list[str]) -> bool:
        return any(self.build(s) for s in lines) and not any(
            s.startswith(("[FIRMWARE:", "[AXS:", "[NEWOPT:"))
            or "grblhal" in s.lower()
            or "fluidnc" in s.lower()
            for s in lines
        )

    def status(self, line: str) -> Report:
        fields = line[1:-1].split("|")
        state, sep, sub = fields[0].partition(":")
        if state not in self.states or (sep and not sub.isdecimal()):
            raise ReplyProblem(FieldIssue.STATE)
        report = Report(state, int(sub) if sep else None)
        for token in fields[1:]:
            name, delimiter, value = token.partition(":")
            if not delimiter or not name or name in report.fields:
                raise ReplyProblem(FieldIssue.FIELD)
            report.fields[name] = value
        raw = report.fields
        if ("MPos" in raw) == ("WPos" in raw):
            raise ReplyProblem(FieldIssue.POSITION)
        pos = status_values(
            raw.get("MPos", raw.get("WPos", "")), 3, self.max_axes, FieldIssue.COORDINATES
        )
        if "WCO" in raw:
            self.offset = status_values(raw["WCO"], len(pos), len(pos), FieldIssue.OFFSET)
        if self.offset is not None and len(self.offset) != len(pos):
            raise ReplyProblem(FieldIssue.OFFSET)
        report.offset = self.offset
        if "MPos" in raw:
            report.machine = pos
            if self.offset is not None:
                report.work = tuple(m - o for m, o in zip(pos, self.offset, strict=True))
        else:
            report.work = pos
            if self.offset is not None:
                report.machine = tuple(w + o for w, o in zip(pos, self.offset, strict=True))
        if "FS" in raw and "F" in raw:
            raise ReplyProblem(FieldIssue.RATES)
        if "FS" in raw:
            report.feed, report.spindle = status_values(raw["FS"], 2, 2, FieldIssue.RATES)
        elif "F" in raw:
            report.feed = status_values(raw["F"], 1, 1, FieldIssue.RATES)[0]
        report.pins = raw.get("Pn", "")
        report.accessories = raw.get("A")
        return report

    def parse(self, raw: bytes) -> Event:
        check(0 < len(raw) <= MAX_FRAME, "badFrame")
        try:
            text = raw.rstrip(b"\r\n").decode("ascii")
        except UnicodeDecodeError as exc:
            raise Problem("badFrame") from exc
        check(text.isprintable() and text, "badFrame")
        if text == "ok":
            return Event("ack")
        if text.startswith("<") and text.endswith(">"):
            return Event("status", self.status(text))
        if match := re.fullmatch(r"(ALARM|error):(\d{1,5})", text):
            return Event(match[1].lower(), int(match[2]))
        if text.startswith(("Grbl ", "grblHAL ", "FluidNC ")):
            self.offset = None
            return Event("reset", text)
        if match := re.fullmatch(r"\$(\d{1,4})=([-+]?\d+(?:\.\d+)?)", text):
            return Event("setting", (int(match[1]), numbers(match[2], 1, 1)[0]))
        if text.startswith("[") and text.endswith("]"):
            return Event("message", text)
        raise Problem("badFrame")
