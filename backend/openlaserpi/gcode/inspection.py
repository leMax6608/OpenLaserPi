"""An immutable record of a complete physical-program preflight.

The HTTP client receives an opaque approval ID. Only the server keeps this
small record, never the source bytes or the display sample in the approval.
"""

import hashlib
import io
from collections.abc import Iterator
from dataclasses import InitVar, dataclass
from typing import Any, BinaryIO

from openlaserpi.core import check
from openlaserpi.gcode.model import Context
from openlaserpi.gcode.preview import preview

_ISSUED = object()
Box = tuple[float, float, float, float]


@dataclass(frozen=True, slots=True)
class CheckedProgram:
    issuer: InitVar[object]
    context: Context
    checksum: str
    count: int
    seconds: float
    bounds: Box
    marks: Box | None
    frame: Box
    peak_pwm: float

    def __post_init__(self, issuer: object) -> None:
        # Keep construction confined to the completed parser pass. This is
        # an internal invariant, not a way to authenticate external input.
        check(issuer is _ISSUED and self.context.physical, "integrity")

    def require(self, ctx: Context | None, checksum: str, count: int, emitting: bool) -> None:
        check(
            self.context == ctx
            and self.checksum == checksum
            and self.count == count
            and (self.marks is not None) == emitting,
            "integrity",
        )


def inspect_program(
    source: BinaryIO, checksum: str, ctx: Context
) -> tuple[CheckedProgram, dict[str, Any]]:
    check(ctx.physical, "unsafeState", 409)
    hasher = hashlib.sha256()

    def measured(lines: io.TextIOWrapper) -> Iterator[str]:
        # Preserve CR, CRLF and LF in the digest. The physical parser accepts
        # ASCII only, and the same newline splitting is used in transmission.
        while line := lines.readline(4097):
            hasher.update(line.encode("ascii"))
            yield line

    with io.TextIOWrapper(source, encoding="ascii", newline="") as lines:
        report = preview(measured(lines), ctx)
    check(hasher.hexdigest() == checksum, "integrity")
    result = CheckedProgram(
        _ISSUED,
        ctx,
        checksum,
        report["total"],
        report["seconds"],
        tuple(report["bounds"]),
        tuple(report["markBounds"]) if report["markBounds"] else None,
        tuple(report["frameBounds"]),
        report["maxPower"],
    )
    return result, report
