"""Inner contours first for disjoint, closed centerlines at output precision."""

import math
from collections.abc import Iterator
from dataclasses import dataclass

from openlaserpi.core import check
from openlaserpi.materials.schema import Process
from openlaserpi.projects.geometry import Path, outlines
from openlaserpi.projects.schema import Layer, Point, Shape

Vertex = tuple[int, int]
MAX_CONTOURS = 2000
MAX_VERTICES = 80000
MAX_WORK = 2_000_000


@dataclass(frozen=True, slots=True)
class Cut:
    object_id: str
    contour: int
    path: Path
    settings: Process


@dataclass(frozen=True, slots=True)
class Edge:
    ring: int
    index: int
    a: Vertex
    b: Vertex
    left: int
    right: int
    low: int
    high: int


@dataclass(slots=True)
class Budget:
    remaining: int = MAX_WORK

    def spend(self, count: int) -> None:
        self.remaining -= count
        check(self.remaining >= 0, "cutComplex")


def ticks(value: float) -> int:
    # Same rounding as compiler.fmt. Work with integers afterwards so a
    # collapsed or touching segment cannot hide behind floating point noise.
    return int(f"{value:.4f}".replace(".", ""))


def orientation(a: Vertex, b: Vertex, c: Vertex) -> int:
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def crossing(a: Edge, b: Edge) -> bool:
    # Called only for overlapping closed bounding boxes.
    return (
        orientation(a.a, a.b, b.a) * orientation(a.a, a.b, b.b) <= 0
        and orientation(b.a, b.b, a.a) * orientation(b.a, b.b, a.b) <= 0
    )


def ring_edges(ring: int, points: list[Vertex]) -> Iterator[Edge]:
    check(len(points) >= 4 and points[0] == points[-1], "cutClosed")
    area = 0
    for i, (a, b) in enumerate(zip(points, points[1:], strict=False)):
        check(a != b, "cutAmbiguous")
        area += a[0] * b[1] - a[1] * b[0]
        prev = points[i - 1] if i else points[-2]
        if orientation(prev, a, b) == 0:
            # Consecutive collinear segments may continue, but never double back.
            check(
                (a[0] - prev[0]) * (b[0] - a[0]) + (a[1] - prev[1]) * (b[1] - a[1]) > 0,
                "cutAmbiguous",
            )
        yield Edge(
            ring, i, a, b, min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1])
        )
    check(area != 0, "cutAmbiguous")


def validate(rings: list[list[Vertex]], budget: Budget) -> None:
    pending = sorted(
        (edge for i, ring in enumerate(rings) for edge in ring_edges(i, ring)), key=lambda e: e.left
    )
    active: list[Edge] = []
    for edge in pending:
        budget.spend(len(active))
        active = [e for e in active if e.right >= edge.left]
        for other in active:
            if other.high < edge.low or edge.high < other.low:
                continue
            if other.ring == edge.ring and abs(other.index - edge.index) in (
                1,
                len(rings[edge.ring]) - 2,
            ):
                continue
            check(not crossing(edge, other), "cutAmbiguous")
        active.append(edge)


def inside(point: Vertex, ring: list[Vertex]) -> bool:
    # After rejecting contacts, any one vertex identifies containment.
    hit = False
    a = ring[0]
    for b in ring[1:]:
        if (a[1] > point[1]) != (b[1] > point[1]) and (orientation(a, b, point) > 0) == (
            b[1] > a[1]
        ):
            hit = not hit
        a = b
    return hit


def depths(paths: list[Path], budget: Budget) -> list[int]:
    check(len(paths) <= MAX_CONTOURS and sum(map(len, paths)) <= MAX_VERTICES, "cutComplex")
    rings = [[(ticks(x), ticks(y)) for x, y in path] for path in paths]
    validate(rings, budget)
    boxes = []
    for ring in rings:
        xs = [v[0] for v in ring]
        ys = [v[1] for v in ring]
        boxes.append((min(xs), min(ys), max(xs), max(ys)))
    result = []
    for i, ring in enumerate(rings):
        budget.spend(len(boxes))
        depth = 0
        x, y = ring[0]
        for j, (left, bottom, right, top) in enumerate(boxes):
            if i != j and left < x < right and bottom < y < top:
                budget.spend(len(rings[j]))
                depth += inside(ring[0], rings[j])
        result.append(depth)
    return result


def plan(
    layer: Layer, objects: list[Shape], start: Point, budget: Budget
) -> Iterator[tuple[int, Cut]]:
    cuts: list[Cut] = []
    vertices = 0
    for obj in objects:
        settings = obj.override or layer.settings
        check(settings.operation == "cut" and obj.kind != "image", "cutLayer")
        for index, path in enumerate(outlines(obj)):
            vertices += len(path)
            check(len(cuts) < MAX_CONTOURS and vertices <= MAX_VERTICES, "cutComplex")
            cuts.append(Cut(obj.id, index + 1, path, settings))
    levels = depths([cut.path for cut in cuts], budget)
    groups: dict[int, list[Cut]] = {}
    for level, cut in zip(levels, cuts, strict=True):
        groups.setdefault(level, []).append(cut)
    at = start
    for level in sorted(groups, reverse=True):
        group = groups[level]
        while group:
            choice = 0
            if layer.settings.optimize and len(group) > 1:
                budget.spend(len(group))
                choice = min(range(len(group)), key=lambda i: math.dist(at, group[i].path[0]))
            cut = group.pop(choice)
            yield level, cut
            at = cut.path[0]
