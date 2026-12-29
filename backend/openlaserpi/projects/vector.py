"""Convert documented planar SVG and ASCII DXF geometry to millimetres."""

import base64
import math
import re
from collections import defaultdict
from pathlib import Path
from typing import Any
from xml.etree.ElementTree import Element

from fontTools.misc.transform import Transform
from fontTools.svgLib.path import parse_path
from PIL import Image

from openlaserpi.core import Problem, check
from openlaserpi.projects.geometry import Path as Polyline
from openlaserpi.projects.import_groups import Groups, Paint, dxf_layer
from openlaserpi.projects.importers import read_design
from openlaserpi.projects.paths import Pen, normalise

NUMBER = r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?"
MM = {
    "mm": 1.0,
    "cm": 10.0,
    "in": 25.4,
    "px": 25.4 / 96,
    "": 25.4 / 96,
    "pt": 25.4 / 72,
    "pc": 25.4 / 6,
}


def numeric(text: str) -> float:
    check(re.fullmatch(NUMBER, text.strip()), "unsafeDesign")
    value = float(text)
    check(math.isfinite(value) and abs(value) <= 1e7, "limit")
    return value


def sequence(text: str) -> list[float]:
    check(not re.sub(NUMBER, "", text).strip(", \t\r\n"), "unsafeDesign")
    return [numeric(n) for n in re.findall(NUMBER, text)]


def length(text: str) -> float:
    match = re.fullmatch("(" + NUMBER + r")\s*(mm|cm|in|px|pt|pc)?", text.strip())
    if not match:
        raise Problem("unsupportedDesign")
    return numeric(match[1]) * MM[match[2] or ""]


def matrix(value: str) -> Transform:
    result = Transform()
    start = 0
    for m in re.finditer(r"([a-zA-Z]+)\(([^()]*)\)", value):
        check(not value[start : m.start()].strip(", \t"), "unsupportedDesign")
        start = m.end()
        op = m[1]
        args = sequence(m[2])
        if op == "matrix" and len(args) == 6:
            result = result.transform(Transform(*args))
        elif op == "translate" and len(args) in (1, 2):
            result = result.translate(*args)
        elif op == "scale" and len(args) in (1, 2):
            result = result.scale(*args)
        elif op == "rotate" and len(args) in (1, 3):
            x, y = args[1:] if len(args) == 3 else (0.0, 0.0)
            result = result.translate(x, y).rotate(math.radians(args[0])).translate(-x, -y)
        else:
            raise Problem("unsupportedDesign")
        check(all(math.isfinite(v) and abs(v) <= 1e7 for v in result), "limit")
    check(not value[start:].strip(), "unsupportedDesign")
    return result


def ellipse(
    cx: float, cy: float, rx: float, ry: float, first: float = 0, sweep: float = math.tau
) -> Polyline:
    check(rx > 0 and ry > 0 and sweep > 0 and math.isfinite(sweep), "unsafeDesign")
    n = 4 * max(8, min(512, math.ceil(sweep * math.sqrt(max(rx, ry) / 0.16) / 4)))
    return [
        (cx + rx * math.cos(first + sweep * i / n), cy + ry * math.sin(first + sweep * i / n))
        for i in range(n + 1)
    ]


def svg_paths(root: Element, groups: Groups | None = None) -> list[Polyline]:
    out: list[Polyline] = []
    count = 0
    if "viewBox" in root.attrib:
        view = sequence(root.attrib["viewBox"])
        check(len(view) == 4 and min(view[2:]) > 0, "unsafeDesign")
        x, y, w, h = view
        sx = length(root.get("width", str(w))) / w
        sy = length(root.get("height", str(h))) / h
        if root.get("preserveAspectRatio", "xMidYMid meet") != "none":
            check(
                root.get("preserveAspectRatio", "xMidYMid meet") in ("xMidYMid", "xMidYMid meet"),
                "unsupportedDesign",
            )
            sx = sy = min(sx, sy)
        check(min(sx, sy) > 0, "unsafeDesign")
        viewport = Transform().scale(sx, -sy).translate(-x, -y)
    else:
        viewport = Transform().scale(MM["px"], -MM["px"])

    def walk(node: Element, parent: Transform, paint: Paint):
        nonlocal count
        tag = node.tag.split("}")[-1]
        if (
            tag in ("title", "desc", "defs")
            or node.get("display") == "none"
            or node.get("visibility") == "hidden"
        ):
            return
        transform = parent.transform(matrix(node.get("transform", "")))
        if groups is not None:
            paint = paint.child(node)
        if tag in ("svg", "g"):
            check(node is root or tag == "g", "unsupportedDesign")
            for child in node:
                walk(child, transform, paint)
            return

        def num(key: str) -> float:
            raw = node.get(key, "0")
            return numeric(raw) if re.fullmatch(NUMBER, raw.strip()) else length(raw) / MM["px"]

        paths: list[Polyline] = []
        if tag == "path":
            d = node.get("d", "").strip()
            check(
                d
                and d[0] in "mM"
                and len(d) <= 300000
                and re.fullmatch(r"[aAcChHlLmMqQsStTvVzZ0-9eE+.,\s-]+", d),
                "unsafeDesign",
            )
            pen = Pen()
            parse_path(d, pen)
            paths = pen.paths
        elif tag == "line":
            paths = [[(num("x1"), num("y1")), (num("x2"), num("y2"))]]
        elif tag == "rect":
            check(num("rx") == num("ry") == 0, "unsupportedDesign")
            left, top = num("x"), num("y")
            right, bottom = left + num("width"), top + num("height")
            check(right > left and bottom > top, "unsafeDesign")
            paths = [[(left, top), (right, top), (right, bottom), (left, bottom), (left, top)]]
        elif tag in ("polygon", "polyline"):
            points = sequence(node.get("points", ""))
            check(len(points) >= 4 and len(points) % 2 == 0, "unsafeDesign")
            path = list(zip(points[::2], points[1::2], strict=True))
            if tag == "polygon":
                path.append(path[0])
            paths = [path]
        elif tag in ("circle", "ellipse"):
            rx, ry = (num("r"), num("r")) if tag == "circle" else (num("rx"), num("ry"))
            paths = [ellipse(num("cx"), num("cy"), rx, ry)]
        else:
            raise Problem("unsupportedDesign")
        count += sum(map(len, paths))
        check(count <= 60000, "limit")
        if groups is not None:
            groups.record(paint.key(), paths)
        out.extend([transform.transformPoint(pt) for pt in path] for path in paths)

    walk(root, viewport, Paint())
    return out


def dxf_paths(
    pairs: list[tuple[int, str]], unit: str, groups: Groups | None = None
) -> list[Polyline]:
    scales = {1: 25.4, 4: 1.0, 5: 10.0, 6: 1000.0}
    measure = 0
    if (9, "$INSUNITS") in pairs:
        code, raw = pairs[pairs.index((9, "$INSUNITS")) + 1]
        check(code == 70, "unsafeDesign")
        measure = int(raw)
    if measure:
        check(measure in scales, "unsupportedDesign")
        scale = scales[measure]
    else:
        check(unit in ("in", "mm"), "dxfUnits")
        scale = MM[unit]
    start = pairs.index((2, "ENTITIES"))
    check(start >= 1 and pairs[start - 1] == (0, "SECTION"), "unsafeDesign")
    n = start + 1
    result: list[Polyline] = []
    count = 0
    while n < len(pairs):
        code, entity = pairs[n]
        check(code == 0, "unsafeDesign")
        if entity == "ENDSEC":
            return result
        n += 1
        data: dict[int, list[str]] = defaultdict(list)
        while n < len(pairs) and pairs[n][0] != 0:
            data[pairs[n][0]].append(pairs[n][1])
            n += 1

        def scalar(k: int, values: dict[int, list[str]] = data) -> float:
            check(len(values[k]) == 1, "unsafeDesign")
            return numeric(values[k][0])

        check(
            not any(numeric(x) for k in (30, 31, 38, 39, 42, 210, 220) for x in data[k])
            and all(numeric(z) == 1 for z in data[230]),
            "unsupportedDesign",
        )
        path: Polyline
        if entity == "LINE":
            path = [(scalar(10), scalar(20)), (scalar(11), scalar(21))]
        elif entity == "LWPOLYLINE":
            check(
                len(data[10]) == len(data[20]) == scalar(90) and len(data[10]) >= 2, "unsafeDesign"
            )
            path = [(numeric(x), numeric(y)) for x, y in zip(data[10], data[20], strict=True)]
            if data[70] and int(scalar(70)) & 1:
                path.append(path[0])
        elif entity in ("CIRCLE", "ARC"):
            first, sweep = 0.0, math.tau
            if entity == "ARC":
                first = math.radians(scalar(50))
                sweep = (math.radians(scalar(51)) - first) % math.tau
            path = ellipse(scalar(10), scalar(20), scalar(40), scalar(40), first, sweep)
        else:
            raise Problem("unsupportedDesign")
        count += len(path)
        check(count <= 60000, "limit")
        if groups is not None:
            groups.record(dxf_layer(data[8]), [path])
        result.append([(x * scale, y * scale) for x, y in path])
    raise Problem("unsafeDesign")


def convert(name: str, content: bytes, unit: str = "", *, layers: bool = False) -> dict[str, Any]:
    try:
        data = read_design(name, content)
        if isinstance(data, Image.Image):
            data.thumbnail((900, 900), Image.Resampling.LANCZOS)
            return {
                "kind": "image",
                "image": {
                    "cols": data.width,
                    "rows": data.height,
                    "pixels": base64.b64encode(data.tobytes()).decode(),
                },
                "width": 60.0,
                "height": 60 * data.height / data.width,
            }
        svg = Path(name).suffix.lower() == ".svg"
        groups = Groups("svg" if svg else "dxf") if layers else None
        paths = svg_paths(data, groups) if svg else dxf_paths(data, unit, groups)
        local, w, h = normalise(paths)
        check(max(w, h) <= 5000, "limit")
        shape: dict[str, Any] = {"kind": "path", "paths": local, "width": w, "height": h}
        if groups and (details := groups.describe(len(local))):
            shape["groups"] = details
        return shape
    except Problem:
        raise
    except (
        ValueError,
        TypeError,
        IndexError,
        KeyError,
        ArithmeticError,
        AssertionError,
        AttributeError,
        RecursionError,
    ) as exc:
        raise Problem("unsafeDesign") from exc
