"""Online bounds and a progressively sampled display. Every block is checked."""

import math
from collections.abc import Iterable
from typing import Any

from openlaserpi.gcode.model import Context
from openlaserpi.gcode.parser import extremes, parse
from openlaserpi.gcode.program import Program

MAX_SEGMENTS = 12_000


def include(bounds: list[float], x: float, y: float) -> None:
    bounds[0] = min(bounds[0], x)
    bounds[1] = min(bounds[1], y)
    bounds[2] = max(bounds[2], x)
    bounds[3] = max(bounds[3], y)


def preview(lines: Iterable[str], ctx: Context, limit: int = MAX_SEGMENTS) -> dict[str, Any]:
    segments: list[list[Any]] = []
    bounds = [math.inf, math.inf, -math.inf, -math.inf]
    mark = bounds.copy()
    seconds = travel = burn = feed = power = 0.0
    step = 1
    seen = count = 0
    layers: list[str] = []
    program = Program()
    for count, b in enumerate(parse(lines, ctx, program), 1):
        seconds += b.duration
        if not b.length:
            continue
        if b.pwm:
            burn += b.length
        else:
            travel += b.length
        feed = max(feed, b.feed)
        power = max(power, b.pwm)
        for x, y in extremes(b):
            include(bounds, x, y)
            if b.pwm:
                include(mark, x, y)
        if b.layer not in layers and len(layers) < 128:
            layers.append(b.layer)
        layer = layers.index(b.layer) if b.layer in layers else -1
        parts = (
            max(1, min(512, math.ceil(abs(b.arc.sweep) * math.sqrt(b.arc.radius / 0.2))))
            if b.arc
            else 1
        )
        for i in range((-seen) % step, parts, step):
            x1, y1, _ = b.position(i / parts)
            x2, y2, _ = b.position((i + 1) / parts)
            segments.append(
                [
                    round(x1, 4),
                    round(y1, 4),
                    round(x2, 4),
                    round(y2, 4),
                    round(b.pwm / ctx.power * 100, 2),
                    round(b.feed, 3),
                    count,
                    layer,
                ]
            )
        seen += parts
        if len(segments) > limit:
            segments = segments[::2]
            step *= 2
    return {
        "bounds": bounds,
        "markBounds": mark if burn else None,
        "total": count,
        "seconds": round(seconds, 3),
        "burn": round(burn, 3),
        "travel": round(travel, 3),
        "maxFeed": feed,
        "maxPower": power,
        "segments": segments,
        "sampled": step > 1,
        "layers": layers,
        "offset": ctx.offset,
        "position": ctx.position,
        "program": program.report(),
    }
