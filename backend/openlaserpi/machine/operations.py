"""Immutable physical requests. Only preflighted programs or bounded local actions."""

import hashlib
import io
import math
from collections.abc import Callable, Iterator
from dataclasses import dataclass

from openlaserpi.core import Problem, check, digest
from openlaserpi.gcode.inspection import CheckedProgram
from openlaserpi.gcode.model import Block, Context, Point
from openlaserpi.gcode.parser import parse
from openlaserpi.machine.travel import TARGETED, TravelTarget, plan_target, rectangle
from openlaserpi.safety.gate import Mode


@dataclass(frozen=True)
class Permit:
    requested: int
    generation: int


@dataclass(frozen=True)
class Operation:
    kind: str
    permission: Permit
    context: Context | None
    content: bytes = b""
    checksum: str = ""
    count: int = 0
    emitting: bool = False
    air: bool = False
    program: CheckedProgram | None = None

    @property
    def mode(self) -> Mode:
        return "laser" if self.emitting else "motion"

    def blocks(self, pulse: Callable[[], None]) -> Iterator[Block]:
        ctx = self.context
        check(ctx and ctx.physical and self.content and self.count > 0, "unsafeState", 409)
        assert ctx is not None

        def monitored(lines: io.TextIOWrapper) -> Iterator[str]:
            for n, line in enumerate(lines):
                if not n % 32:
                    pulse()
                yield line

        with io.TextIOWrapper(io.BytesIO(self.content), encoding="ascii") as lines:
            yield from parse(monitored(lines), ctx)

    def verify(self, pulse: Callable[[], None]) -> None:
        # A reviewed job has already passed the entire parser, including the
        # last block. Compare all relevant inputs before writing any commands.
        check(self.kind in ("job", "jog", "return", "frame", *TARGETED), "invalid")
        check(isinstance(self.content, bytes) and self.content, "integrity")
        hasher = hashlib.sha256()
        view = memoryview(self.content)
        for start in range(0, len(view), 131072):
            pulse()
            hasher.update(view[start : start + 131072])
        check(hasher.hexdigest() == self.checksum, "integrity")
        if self.program is not None:
            check(self.kind == "job" and type(self.program) is CheckedProgram, "integrity")
            self.program.require(self.context, self.checksum, self.count, self.emitting)
            return
        # Manual paths and standalone adapter calls have no scheduler record.
        count = 0
        emitting = False
        for block in self.blocks(pulse):
            count += 1
            if block.pwm > 0:
                emitting = True
        check(count == self.count and emitting == self.emitting, "integrity")
        check(not emitting or self.kind == "job", "unsafeState", 409)


def decimal(value: float) -> str:
    check(math.isfinite(value), "invalid")
    return f"{value:.4f}".rstrip("0").rstrip(".") if abs(value) >= 0.00005 else "0"


def manual(
    kind: str,
    permission: Permit,
    ctx: Context | None,
    *,
    axis: str = "X",
    delta: float = 0,
    speed: float = 600,
    enabled: bool = False,
    bounds: list[float] | None = None,
    target: TravelTarget | None = None,
) -> Operation:
    check((target is not None) == (kind in TARGETED), "invalid")
    if kind == "home":
        return Operation(kind, permission, ctx)
    if ctx is None or not ctx.physical:
        raise Problem("referenceRequired", 409)
    if kind == "air":
        check(ctx.air, "capability")
        return Operation(kind, permission, ctx, air=enabled)
    if kind == "origin":
        return Operation(kind, permission, ctx)
    check(1 <= speed <= ctx.feed, "feed")
    x, y, z = ctx.position
    ox, oy, _ = ctx.offset
    path: list[Point] = []
    if kind in TARGETED:
        path = plan_target(kind, ctx, target)
    elif kind == "jog":
        check(axis in ("X", "Y") and 0 < abs(delta) <= 100, "axis")
        path = [(x + (delta if axis == "X" else 0), y + (delta if axis == "Y" else 0), z)]
    elif kind == "return":
        path = [(ox, oy, z)]
    elif kind == "frame" and bounds and len(bounds) == 4:
        a, b, c, d = bounds
        path = rectangle(a, b, c, d, z)
    else:
        raise Problem("invalid")
    # Use absolute, feed-limited linear travel with output disabled. No rapid,
    # M3/M4, arbitrary text, incremental distance or persistent work shift.
    commands = ["G21G90G17G94G54", "M5S0"]
    previous = ctx.position
    for point in path:
        check(ctx.valid(*point[:2]), "bounds")
        if point == previous:
            continue
        check(ctx.physical and ctx.physical.moves(previous, point), "usbStep", 409)
        commands.append(f"G1X{decimal(point[0] - ox)}Y{decimal(point[1] - oy)}F{decimal(speed)}S0")
        previous = point
    payload = ("\n".join(commands) + "\n").encode("ascii")
    result = Operation(kind, permission, ctx, payload, digest(payload), len(commands))
    result.verify(lambda: None)
    return result
