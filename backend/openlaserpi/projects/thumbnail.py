"""Small project identifiers rendered from saved artwork, never from machine commands."""

import base64
import math

from PIL import Image, ImageDraw

from openlaserpi.projects.geometry import outlines, transform
from openlaserpi.projects.schema import Project, Shape

WIDTH, HEIGHT = 216, 144
PAPER = "#f8fbfa"
CUT = "#a33c23"
ENGRAVE = "#00665c"
_circle = [
    (0.5 + 0.5 * math.cos(i * math.tau / 64), 0.5 + 0.5 * math.sin(i * math.tau / 64))
    for i in range(65)
]


def _raster(shape: Shape, scale: float) -> Image.Image:
    bitmap = shape.image
    assert bitmap is not None
    original = Image.frombytes(
        "L", (bitmap.cols, bitmap.rows), base64.b64decode(bitmap.pixels, validate=True)
    )
    size = max(1, round(shape.width * scale)), max(1, round(shape.height * scale))
    tile = original.resize(size, Image.Resampling.BILINEAR)
    if shape.mirrorX:
        tile = tile.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if shape.mirrorY:
        tile = tile.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    return tile.convert("RGBA").rotate(
        shape.rotation, resample=Image.Resampling.BILINEAR, expand=True
    )


def render_project(data: str) -> Image.Image | None:
    project = Project.model_validate_json(data)
    layers = {layer.id: layer for layer in project.layers if layer.visible}
    objects = [s for s in project.objects if s.layer in layers]
    if not objects:
        return None

    # Use the transformed boxes for a bounded fit even for very short paths
    # inside large objects. Never allocate a bed-sized or toolpath-sized raster.
    corners = [transform(s, pt) for s in objects for pt in ((0, 0), (0, 1), (1, 0), (1, 1))]
    left, top = min(p[0] for p in corners), max(p[1] for p in corners)
    w = max(p[0] for p in corners) - left
    h = top - min(p[1] for p in corners)
    width, height = WIDTH * 2, HEIGHT * 2
    scale = min((width - 36) / max(w, 1e-6), (height - 36) / max(h, 1e-6))
    # A small embedded asset can be repeated hundreds of times at full
    # drawing size. Bound the total expanded area before allocating any tiles.
    if (
        sum(math.ceil(math.hypot(s.width, s.height) * scale + 4) ** 2 for s in objects if s.image)
        > 8_000_000
    ):
        return None
    ox, oy = (width - w * scale) / 2, (height - h * scale) / 2

    def position(x: float, y: float) -> tuple[int, int]:
        return round(ox + (x - left) * scale), round(oy + (top - y) * scale)

    canvas = Image.new("RGB", (width, height), PAPER)
    draw = ImageDraw.Draw(canvas)
    for shape in objects:
        if shape.image:
            tile = _raster(shape, scale)
            cx, cy = position(shape.x + shape.width / 2, shape.y + shape.height / 2)
            canvas.paste(tile, (cx - tile.width // 2, cy - tile.height // 2), tile)
            continue
        process = shape.override or layers[shape.layer].settings
        ink = CUT if process.operation == "cut" else ENGRAVE
        paths = (
            [[transform(shape, pt) for pt in _circle]]
            if shape.kind == "ellipse"
            else outlines(shape)
        )
        for path in paths:
            draw.line([position(x, y) for x, y in path], fill=ink, width=4)
    return canvas.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)
