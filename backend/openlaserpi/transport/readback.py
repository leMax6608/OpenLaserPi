"""Allow-list metadata for one failed diagnostic query. Never retain device text."""

import re
from dataclasses import dataclass

from openlaserpi.controllers.grbl import MAX_FRAME
from openlaserpi.core import Problem

_STAGES = {
    b"?": "status",
    b"$I\n": "identity",
    b"$I+\n": "identity",
    b"$N\n": "startup",
    b"$$\n": "settings",
    b"$G\n": "modes",
    b"$#\n": "offsets",
}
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


@dataclass(slots=True)
class Readback:
    """Counts reset on a new outgoing query, including repeated status polls."""

    baud: int
    stage: str = "greeting"
    kind: str = "silent"
    size: int = 0
    lines: int = 0
    pending: int = 0

    def begin(self, query: bytes) -> None:
        self.stage = _STAGES.get(query, "named")
        self.size = self.lines = self.pending = 0
        self.kind = "silent"

    def received(self, chunk: bytes) -> None:
        self.size += len(chunk)
        self.pending += len(chunk)

    def complete(self, line: bytes) -> None:
        self.lines += 1
        self.pending = max(0, self.pending - len(line))
        self.kind = classify(line)

    def issue(self, cause: Problem, phase: str | None = None) -> Problem:
        if cause.code not in _ERRORS:
            return cause
        kind = self.kind
        if self.pending >= MAX_FRAME:
            kind = "oversize"
        elif self.pending and (not self.lines or cause.code == "timeout"):
            kind = "partial"
        summary = {
            "stage": self.stage,
            "kind": kind,
            "bytes": self.size,
            "lines": self.lines,
            "baud": self.baud,
        }
        if cause.code == "badFrame" and phase:
            return Problem(phase, 409, usb=summary)
        return Problem(cause.code, cause.status, usb=summary)
