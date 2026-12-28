"""Inspect uploads without displaying source markup or dispatching external resources."""

import io
import re
from pathlib import Path
from xml.etree.ElementTree import ParseError

from defusedxml.common import DefusedXmlException
from defusedxml.ElementTree import fromstring
from PIL import Image, UnidentifiedImageError

from openlaserpi.core import Problem, check

MAX_PIXELS = 6_000_000
IMAGE_TYPES = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".bmp": "BMP"}
SVG_ELEMENTS = {
    "svg",
    "g",
    "defs",
    "title",
    "desc",
    "path",
    "rect",
    "line",
    "ellipse",
    "circle",
    "polyline",
    "polygon",
}


def safe_svg(data: bytes):
    check(len(data) <= 2_000_000, "tooLarge")
    try:
        root = fromstring(data, forbid_dtd=True, forbid_entities=True, forbid_external=True)
    except (DefusedXmlException, ParseError, ValueError, LookupError) as exc:
        raise Problem("unsafeDesign") from exc
    check(root.tag in ("svg", "{http://www.w3.org/2000/svg}svg"), "unsafeDesign")
    stack = [(root, 0)]
    count = 0
    while stack:
        node, depth = stack.pop()
        count += 1
        check(depth <= 24 and count <= 5000, "limit")
        check(node.tag.removeprefix("{http://www.w3.org/2000/svg}") in SVG_ELEMENTS, "unsafeDesign")
        for key, value in node.attrib.items():
            local = key.split("}")[-1].lower()
            check(
                not local.startswith("on")
                and local not in {"href", "src", "style", "base", "filter", "mask", "clip-path"}
                and not re.search(r"url\s*\(|javascript:|data:|://|@import", value, re.I),
                "unsafeDesign",
            )
        stack.extend((child, depth + 1) for child in node)
    return root


def raster(name: str, data: bytes) -> Image.Image:
    try:
        with Image.open(io.BytesIO(data), formats=[IMAGE_TYPES[Path(name).suffix.lower()]]) as im:
            check(im.width * im.height <= MAX_PIXELS and getattr(im, "n_frames", 1) == 1, "limit")
            im.load()
            rgba = im.convert("RGBA")
            background = Image.new("L", rgba.size, 255)
            background.paste(rgba.convert("L"), mask=rgba.getchannel("A"))
            return background
    except (
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombError,
        ValueError,
        OverflowError,
        SyntaxError,
    ) as exc:
        raise Problem("unsafeDesign") from exc


def dxf_pairs(data: bytes) -> list[tuple[int, str]]:
    check(data.isascii() and len(data) <= 2_000_000 and b"\0" not in data, "unsafeDesign")
    lines = data.decode("ascii").splitlines()
    check(len(lines) % 2 == 0 and 4 <= len(lines) <= 180_000, "unsafeDesign")
    try:
        pairs = [(int(lines[i]), lines[i + 1].strip()) for i in range(0, len(lines), 2)]
    except ValueError as exc:
        raise Problem("unsafeDesign") from exc
    check(pairs[-1] == (0, "EOF") and (2, "ENTITIES") in pairs, "unsafeDesign")
    check(
        all(
            code not in (1, 3) or not re.search("://|file:|data:", value, re.I)
            for code, value in pairs
        ),
        "unsafeDesign",
    )
    return pairs


def read_design(name: str, data: bytes):
    suffix = Path(name).suffix.lower()
    if suffix == ".svg":
        return safe_svg(data)
    if suffix == ".dxf":
        return dxf_pairs(data)
    if suffix in IMAGE_TYPES:
        return raster(name, data)
    raise Problem("format")
