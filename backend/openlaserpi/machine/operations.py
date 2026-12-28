"""Immutable physical requests. Only preflighted programs or bounded local actions."""

import io
import math
from collections.abc import Callable, Iterator
from dataclasses import dataclass

from openlaserpi.core import Problem, check, digest
from openlaserpi.gcode.model import Block, Context, Point
from openlaserpi.gcode.parser import parse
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
        # Even an invalid last block prevents the first instruction. The bytes are
        # immutable across this pass and the bounded streaming pass.
        check(self.kind in ("job", "jog", "return", "frame"), "invalid")
        check(digest(self.content) == self.checksum, "integrity")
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
) -> Operation:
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
    if kind == "jog":
        check(axis in ("X", "Y") and 0 < abs(delta) <= 100, "axis")
        path = [(x + (delta if axis == "X" else 0), y + (delta if axis == "Y" else 0), z)]
    elif kind == "return":
        path = [(ox, oy, z)]
    elif kind == "frame" and bounds and len(bounds) == 4:
        a, b, c, d = bounds
        check(a <= c and b <= d and (c > a or d > b), "bounds")
        path = [(a, b, z), (c, b, z), (c, d, z), (a, d, z), (a, b, z)]
    else:
        raise Problem("invalid")
    # Use absolute, feed-limited linear travel with output disabled. No rapid,
    # M3/M4, arbitrary text, incremental distance or persistent work shift.
    commands = ["G21G90G17G94G54", "M5S0"]
    previous = ctx.position
    for target in path:
        check(ctx.valid(*target[:2]), "bounds")
        if target == previous:
            continue
        check(ctx.physical and ctx.physical.moves(previous, target), "usbStep", 409)
        commands.append(
            f"G1X{decimal(target[0] - ox)}Y{decimal(target[1] - oy)}F{decimal(speed)}S0"
        )
        previous = target
    payload = ("\n".join(commands) + "\n").encode("ascii")
    result = Operation(kind, permission, ctx, payload, digest(payload), len(commands))
    result.verify(lambda: None)
    return result
