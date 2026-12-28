"""Deterministic world transforms, scan lines and ordering."""

import math
from collections.abc import Iterator

from openlaserpi.core import Problem, check
from openlaserpi.projects.schema import Point, Shape

Path = list[Point]


def transform(obj: Shape, pt: Point) -> Point:
    u, v = pt
    dx = (u - 0.5) * obj.width * (-1 if obj.mirrorX else 1)
    dy = (v - 0.5) * obj.height * (-1 if obj.mirrorY else 1)
    radians = math.radians(obj.rotation)
    c, s = math.cos(radians), math.sin(radians)
    return (obj.x + obj.width / 2 + c * dx - s * dy, obj.y + obj.height / 2 + s * dx + c * dy)


def outlines(obj: Shape) -> list[Path]:
    local: list[Path]
    if obj.kind == "rect":
        local = [[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0), (0.0, 0.0)]]
    elif obj.kind == "line":
        local = [[(0.0, 0.0), (1.0, 1.0)]]
    elif obj.kind in ("ellipse", "polygon"):
        count = (
            obj.sides
            if obj.kind == "polygon"
            else 4 * max(8, math.ceil(math.pi * math.sqrt(max(obj.width, obj.height) / 0.08) / 4))
        )
        path = [
            (0.5 + math.cos(math.tau * i / count) / 2, 0.5 + math.sin(math.tau * i / count) / 2)
            for i in range(count)
        ]
        local = [[*path, path[0]]]
    elif obj.kind == "image":
        raise Problem("imageOperation")
    else:
        local = obj.paths
    return [[transform(obj, pt) for pt in path] for path in local]


def scanlines(paths: list[Path], interval: float) -> Iterator[Path]:
    check(paths and all(len(p) >= 4 and math.dist(p[0], p[-1]) <= 1e-6 for p in paths), "openPath")
    edges = sorted(
        (min(y1, y2), max(y1, y2), x1, y1, (x2 - x1) / (y2 - y1))
        for path in paths
        for (x1, y1), (x2, y2) in zip(path, path[1:], strict=False)
        if y1 != y2
    )
    check(edges, "openPath")
    bottom = edges[0][0]
    top = max(edge[1] for edge in edges)
    total = math.ceil((top - bottom) / interval)
    check(0 < total <= 50000, "limit")
    active: list[tuple[float, float, float, float, float]] = []
    first = 0
    operations = 0
    for i in range(total):
        y = bottom + min((i + 0.5) * interval, top - bottom - 1e-8)
        while first < len(edges) and edges[first][0] <= y:
            active.append(edges[first])
            first += 1
        active = [e for e in active if e[1] > y]
        operations += len(active)
        check(operations <= 100_000, "limit")
        xs = sorted(x + (y - start) * slope for _, _, x, start, slope in active)
        check(len(xs) % 2 == 0, "openPath")
        for a, b in zip(xs[::2], xs[1::2], strict=True):
            if b - a > 1e-5:
                yield [(a, y), (b, y)]


def order(paths: list[Path], from_point: Point) -> Iterator[Path]:
    check(len(paths) <= 2000, "limit")
    pending = paths.copy()
    at = from_point
    while pending:
        index = min(range(len(pending)), key=lambda i: math.dist(at, pending[i][0]))
        path = pending.pop(index)
        yield path
        at = path[-1]
