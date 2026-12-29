"""Convert trusted font glyphs and user path data into bounded polylines."""

import math
from pathlib import Path
from typing import Any

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont

from openlaserpi.core import check
from openlaserpi.projects.geometry import Path as Polyline
from openlaserpi.projects.schema import Point

FONT = Path(__file__).parent / "fonts" / "outline.ttf"


class Pen(BasePen):
    def __init__(self, glyphs: Any = None, tolerance: float = 0.02):
        super().__init__(glyphs)
        self.paths: list[Polyline] = []
        self.offset = 0.0
        self.count = 0
        self.tolerance = tolerance

    def _point(self, pt: Point) -> Point:
        self.count += 1
        check(self.count <= 50000 and all(math.isfinite(v) and abs(v) <= 1e7 for v in pt), "limit")
        return (pt[0] + self.offset, pt[1])

    def _moveTo(self, pt: Point) -> None:
        self.paths.append([self._point(pt)])

    def _lineTo(self, pt: Point) -> None:
        self.paths[-1].append(self._point(pt))

    def _curveToOne(self, one: Point, two: Point, end: Point) -> None:
        a = self._getCurrentPoint()
        check(a is not None, "unsafeDesign")
        length = math.dist(a, one) + math.dist(one, two) + math.dist(two, end)
        check(math.isfinite(length) and length < 1e8, "limit")
        steps = max(4, min(128, math.ceil(math.sqrt(length / self.tolerance))))
        for i in range(1, steps + 1):
            t = i / steps
            s = 1 - t
            self._lineTo(
                (
                    s**3 * a[0] + 3 * s * s * t * one[0] + 3 * s * t * t * two[0] + t**3 * end[0],
                    s**3 * a[1] + 3 * s * s * t * one[1] + 3 * s * t * t * two[1] + t**3 * end[1],
                )
            )

    def _closePath(self) -> None:
        path = self.paths[-1]
        if path[-1] != path[0]:
            path.append(path[0])


def normalise(paths: list[Polyline]) -> tuple[list[Polyline], float, float]:
    valid = [p for p in paths if len(p) >= 2]
    check(valid and sum(map(len, valid)) <= 60000, "unsafeDesign")
    xs = [x for p in valid for x, _ in p]
    ys = [y for p in valid for _, y in p]
    x, y = min(xs), min(ys)
    w, h = max(0.001, max(xs) - x), max(0.001, max(ys) - y)
    check(all(math.isfinite(v) and abs(v) < 1e8 for v in (x, y, w, h)), "unsafeDesign")
    return [[(round((a - x) / w, 7), round((b - y) / h, 7)) for a, b in p] for p in valid], w, h


def label_outlines(lines: list[str]) -> list[dict[str, Any]]:
    """One local font read for a bounded set of independent labels."""
    check(0 < len(lines) <= 12 and sum(map(len, lines)) <= 480, "limit")
    outlines: list[dict[str, Any]] = []
    remaining = 80_000
    with TTFont(FONT, lazy=True) as font:
        cmap = font.getBestCmap()
        glyphs = font.getGlyphSet()
        for index, text in enumerate(lines, start=1):
            check(0 < len(text) <= 120 and text.isprintable() and text.strip(), "font", line=index)
            pen = Pen(glyphs, tolerance=5)
            for char in text:
                key = cmap.get(ord(char))
                check(key, "font", line=index)
                glyph = glyphs[key]
                glyph.draw(pen)
                pen.offset += glyph.width
            paths, width, height = normalise(pen.paths)
            remaining -= sum(map(len, paths))
            check(remaining >= 0, "limit", line=index)
            outlines.append({"paths": paths, "ratio": width / height})
    return outlines


def text_paths(text: str) -> dict[str, Any]:
    return label_outlines([text])[0]
