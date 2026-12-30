"""Allow-listed metadata for one diagnostic query. Never retain device text."""

import re
from dataclasses import asdict, dataclass, field
from typing import Any

from openlaserpi.controllers.esp32 import CHANNELS
from openlaserpi.controllers.grbl import (
    MAX_FRAME,
    FieldIssue,
    Grbl,
    IdentityIssue,
    ReplyProblem,
    Report,
)
from openlaserpi.core import Problem, check

_STAGES = {
    b"?": "status",
    b"$I\n": "identity",
    b"$I+\n": "identity",
    b"$N\n": "startup",
    b"$$\n": "settings",
    b"$G\n": "modes",
    b"$#\n": "offsets",
}
_NAMED = {f"[{name}]\n".encode("ascii"): name for name in CHANNELS}
_REPLY = re.compile(rb"(ALARM|error):([0-9]{1,5})\r?\n")
_LEGACY = re.compile(rb"<[A-Za-z]+,(?:MPos|WPos):")
_ERRORS = frozenset(
    {
        "badFrame",
        "timeout",
        "reset",
        "alarm",
        "controllerError",
        "firmware",
        "reportIncomplete",
        "usbSettings",
        "usbStartup",
        "espReport",
        "linkLost",
    }
)


def classify(line: bytes) -> str:
    """Describe the wire format only. Never infer a firmware or authorize a command."""
    if len(line) > MAX_FRAME:
        return "oversize"
    line = line.removesuffix(b"\n").removesuffix(b"\r")
    if not line:
        return "blank"
    if b"\r" in line or b"\n" in line:
        return "delimiter"
    if not (line.isascii() and all(32 <= c <= 126 for c in line)):
        return "binary"
    if _LEGACY.match(line):
        return "comma"
    if line.startswith(b"<"):
        return "status"
    if line.startswith((b"Grbl ", b"grblHAL ", b"FluidNC ")):
        return "banner"
    if line.startswith(
        (b"[MSG:Grbl_ESP32 ", b"[MSG:Compiled with ESP32 SDK:", b"[MSG:Using machine:")
    ):
        return "espBoot"
    if line.startswith(b"["):
        return "message"
    if line.startswith(b"$"):
        return "setting"
    if line == b"ok" or line.startswith((b"error:", b"ALARM:")):
        return "response"
    return "text"


@dataclass(frozen=True, slots=True)
class StatusShape:
    """Only field names and presence flags. An idle label does not prove zero output."""

    greeting: str
    position: str
    rates: str
    offset: bool
    activity: bool
    inputs: bool
    locked: bool

    @classmethod
    def from_report(cls, report: Report, greeting: str, locked: bool) -> "StatusShape":
        return cls(
            greeting=greeting,
            position="MPos" if "MPos" in report.fields else "WPos",
            rates="FS" if "FS" in report.fields else "F" if "F" in report.fields else "none",
            offset="WCO" in report.fields,
            activity=bool(report.feed or report.spindle or report.accessories),
            inputs=bool(report.pins),
            locked=locked,
        )


def status_reply(result: dict[str, Any]) -> dict[str, Any]:
    """Expose the same bounded subset for either type of one-shot permit."""
    check(result.get("state") in Grbl.states, "badFrame")
    shape = result.get("shape")
    if isinstance(shape, StatusShape):
        return {"state": result["state"], "shape": asdict(shape)}
    return {"state": result["state"]}


@dataclass(slots=True)
class Readback:
    """Counts reset on a new outgoing query, including repeated status polls."""

    baud: int
    stage: str = "greeting"
    kind: str = "silent"
    size: int = 0
    lines: int = 0
    pending: int = 0
    rom: str | None = None
    frame_bytes: int = 0
    answered: list[str] = field(default_factory=list)
    channel: str | None = None
    reply: tuple[str, int] | None = None

    def answered_query(self) -> None:
        """Remember each validated response group at most once, without any values."""
        if self.stage in _STAGES.values() and self.stage not in self.answered:
            self.answered.append(self.stage)

    def begin(self, query: bytes) -> None:
        self.stage = _STAGES.get(query, "named")
        self.channel = _NAMED.get(query)
        self.reply = None
        self.size = self.lines = self.pending = 0
        self.kind = "silent"

    def received(self, chunk: bytes) -> None:
        self.size += len(chunk)
        self.pending += len(chunk)

    def complete(self, line: bytes) -> None:
        self.lines += 1
        self.frame_bytes = len(line)
        self.pending = max(0, self.pending - len(line))
        self.kind = classify(line)
        self.reply = None
        # Never retain device text, including vendor-specific error messages.
        if self.kind == "response" and (match := _REPLY.fullmatch(line)):
            self.reply = "alarm" if match[1] == b"ALARM" else "error", int(match[2])

    def summary(self, cause: Problem) -> dict[str, Any] | None:
        if cause.code not in _ERRORS:
            return None
        kind = self.kind
        if self.pending >= MAX_FRAME:
            kind = "oversize"
        elif self.pending and (not self.lines or cause.code == "timeout"):
            kind = "partial"
        summary: dict[str, Any] = {
            "stage": self.stage,
            "kind": kind,
            "bytes": self.size,
            "lines": self.lines,
            "baud": self.baud,
        }
        if self.stage == "greeting" and self.rom:
            summary["rom"] = self.rom
            if self.frame_bytes:
                summary["frameBytes"] = self.frame_bytes
        if self.stage == "named" and self.channel in CHANNELS:
            summary["channel"] = self.channel
        if kind == "response" and self.reply:
            category, number = self.reply
            if cause.code == ("alarm" if category == "alarm" else "controllerError"):
                summary["reply"] = {"kind": category, "number": number}
        if self.answered:
            summary["answered"] = list(self.answered)
        if (
            isinstance(cause, ReplyProblem)
            and isinstance(cause.hint, FieldIssue)
            and kind == "status"
        ):
            summary["field"] = cause.hint.value
        if (
            isinstance(cause, ReplyProblem)
            and isinstance(cause.hint, IdentityIssue)
            and self.stage == "identity"
            and kind == "response"
            and not self.reply
        ):
            summary["identityIssue"] = cause.hint.value
        return summary

    def issue(self, cause: Problem, phase: str | None = None) -> Problem:
        summary = self.summary(cause)
        if summary is None:
            return cause
        if cause.code == "badFrame" and phase:
            return Problem(phase, 409, usb=summary)
        return Problem(cause.code, cause.status, usb=summary)
