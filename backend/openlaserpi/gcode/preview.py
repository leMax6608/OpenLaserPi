"""Online bounds and a progressively sampled display. Every block is checked."""

import math
from collections.abc import Iterable
from typing import Any

from openlaserpi.gcode.model import Block, Context
from openlaserpi.gcode.parser import extremes, parse
from openlaserpi.gcode.program import Program

MAX_SEGMENTS = 12_000


def include(bounds: list[float], x: float, y: float) -> None:
    bounds[0] = min(bounds[0], x)
    bounds[1] = min(bounds[1], y)
    bounds[2] = max(bounds[2], x)
    bounds[3] = max(bounds[3], y)


def sample(
    block: Block,
    index: int,
    elapsed: float,
    layer: int,
    power: int,
    part: int,
    parts: int,
) -> tuple[list[Any], list[Any]]:
    """One displayed chord and its source. Part numbers are one-based."""
    x1, y1, _ = block.position((part - 1) / parts)
    x2, y2, _ = block.position(part / parts)
    ratio = block.pwm / power * 100
    xy = [
        round(x1, 4),
        round(y1, 4),
        round(x2, 4),
        round(y2, 4),
        round(ratio, 6) or ratio,
        round(block.feed, 6) or block.feed,
        index,
        layer,
    ]
    info = [
        block.number,
        round(elapsed - block.duration * (1 - part / parts), 6),
        block.pwm,
        block.spindle,
        block.motion,
        block.air,
        part,
        parts,
    ]
    return xy, info


def preview(lines: Iterable[str], ctx: Context, limit: int = MAX_SEGMENTS) -> dict[str, Any]:
    if limit < 1:
        raise ValueError("A preview needs room for at least one segment")
    segments: list[list[Any]] = []
    trace: list[list[Any]] = []
    tail: tuple[Block, int, float, int, int] | None = None
    bounds = [math.inf, math.inf, -math.inf, -math.inf]
    mark = bounds.copy()
    contour = bounds.copy()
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
            # Zero-power Studio paths retain M4 and use G1 between rapid moves.
            if b.motion in (1, 2, 3) and b.spindle == 4:
                include(contour, x, y)
        if b.layer not in layers and len(layers) < 128:
            layers.append(b.layer)
        layer = layers.index(b.layer) if b.layer in layers else -1
        parts = (
            max(1, min(512, math.ceil(abs(b.arc.sweep) * math.sqrt(b.arc.radius / 0.2))))
            if b.arc
            else 1
        )
        # Raise the stride before adding a long arc. This also keeps tiny
        # thumbnail budgets bounded even if one arc contains 512 chords.
        while seen + parts > step * limit:
            segments = segments[::2]
            trace = trace[::2]
            step *= 2
        for i in range((-seen) % step, parts, step):
            xy, info = sample(b, count, seconds, layer, ctx.power, i + 1, parts)
            segments.append(xy)
            trace.append(info)
        tail = b, count, seconds, layer, parts
        seen += parts
    if tail and (seen - 1) % step:
        # Keep the final endpoint without drawing fictitious connectors
        # over skipped moves. Non-motion footer lines have no segments.
        last, index, elapsed, last_layer, n = tail
        xy, info = sample(last, index, elapsed, last_layer, ctx.power, n, n)
        if len(segments) >= limit:
            segments.pop()
            trace.pop()
        segments.append(xy)
        trace.append(info)
    return {
        "bounds": bounds,
        "markBounds": mark if burn else None,
        "frameBounds": (mark if burn else contour if math.isfinite(contour[0]) else bounds).copy(),
        "total": count,
        "seconds": round(seconds, 3),
        "burn": round(burn, 3),
        "travel": round(travel, 3),
        "maxFeed": feed,
        "maxPower": power,
        "segments": segments,
        "trace": trace,
        "segmentCount": seen,
        "sampled": len(segments) < seen,
        "layers": layers,
        "offset": ctx.offset,
        "position": ctx.position,
        "program": program.report(),
    }
