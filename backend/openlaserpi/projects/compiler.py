"""Compile immutable laser-mode programs against the selected machine context."""

import base64
import io
import math
import unicodedata
from collections.abc import Iterator
from typing import Any

from PIL import Image

from openlaserpi.configuration.profiles import Profile
from openlaserpi.core import Problem, check
from openlaserpi.gcode.model import Context
from openlaserpi.gcode.preview import preview
from openlaserpi.materials.schema import Process, pwm
from openlaserpi.projects.cut_order import MAX_CONTOURS, Budget, plan
from openlaserpi.projects.geometry import Path, order, outlines, scanlines, transform
from openlaserpi.projects.schema import (
    Layer,
    MachineBinding,
    Pattern,
    Point,
    Project,
    Raster,
    Shape,
    Sheet,
)
from openlaserpi.safety.commission import identity


def fmt(value: float) -> str:
    return f"{value:.4f}".rstrip("0").rstrip(".") if abs(value) >= 0.00005 else "0"


def normal(value: str) -> str:
    label = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return "".join(c for c in label if c.isprintable() and c not in "?!~;$()")[:48]


def processed_image(image: Raster, width: float, height: float, settings: Process) -> Image.Image:
    cols = max(1, math.ceil(width / settings.interval))
    rows = max(1, math.ceil(height / settings.interval))
    check(cols * rows <= 220_000 and max(cols, rows) <= 5000, "limit")
    source = Image.frombytes("L", (image.cols, image.rows), base64.b64decode(image.pixels))
    gray = source.resize((cols, rows), Image.Resampling.LANCZOS)
    if settings.invert:
        gray = gray.point([255 - i for i in range(256)])
    if settings.mode == "threshold":
        gray = gray.point([255 if i >= settings.threshold else 0 for i in range(256)])
    elif settings.mode == "dither":
        gray = gray.convert("1", dither=Image.Dither.FLOYDSTEINBERG).convert("L")
    return gray


def raster_paths(
    obj: Shape, settings: Process, maximum: int
) -> Iterator[tuple[Point, list[tuple[Point, int]]]]:
    if obj.image is None:
        raise Problem("imageOperation")
    gray = processed_image(obj.image, obj.width, obj.height, settings)
    cols, rows = gray.size
    values = gray.tobytes()
    for j in range(rows):
        reverse = (
            settings.direction == "reverse" or settings.direction == "alternate" and j % 2 == 1
        )
        v = 1 - (j + 0.5) / rows
        start = transform(obj, (1.0 if reverse else 0.0, v))
        row = values[j * cols : (j + 1) * cols]
        if reverse:
            row = row[::-1]
        moves = []
        for i, pixel in enumerate(row):
            if i + 1 < cols and row[i + 1] == pixel:
                continue
            u = (i + 1) / cols
            power = pwm(settings.power * (255 - pixel) / 255, maximum)
            moves.append((transform(obj, (1 - u if reverse else u, v)), power))
        yield start, moves


class Compiler:
    def __init__(self, profile: Profile, key: str, ctx: Context, max_size: int, revision: int = 1):
        self.revision = revision
        self.profile, self.key, self.ctx = profile, key, ctx
        self.max_size = max_size
        self.out = io.StringIO()
        self.at: Point = (ctx.position[0] - ctx.offset[0], ctx.position[1] - ctx.offset[1])
        self.count = 0
        self.segments = 0
        self.blocks = 0
        self.sequence: list[dict[str, Any]] = []
        self.budget = Budget()
        self.sheet: Sheet | None = None

    def emit(self, code: str) -> None:
        self.count += 1
        self.blocks += int(not code.startswith(";"))
        check(self.count <= 250000 and self.out.tell() + len(code) + 1 <= self.max_size, "limit")
        self.out.write(code + "\n")

    def move(self, to: Point, settings: Process | None = None, power: int = 0) -> None:
        x, y = to
        check(self.ctx.valid(x + self.ctx.offset[0], y + self.ctx.offset[1]), "bounds")
        sx, sy = fmt(x), fmt(y)
        if self.sheet:
            # Check both the requested point and the actual decimal coordinates.
            # The initial approach may start off the sheet, always with output off.
            check(self.sheet.covers(x, y) and self.sheet.covers(float(sx), float(sy)), "sheetPaths")
        axes = f"X{sx} Y{sy}"
        if settings:
            self.emit(f"G1 {axes} F{fmt(settings.feed)} S{power}")
            self.segments += 1
        else:
            self.emit(f"G0 {axes} S0")
        self.at = to

    def vectors(self, paths: list[Path], settings: Process, first: int = 0) -> None:
        output = order(paths, self.at) if settings.optimize else iter(paths)
        power = pwm(settings.power, self.ctx.power)
        for i, path in enumerate(output, first):
            if settings.direction == "reverse" or (settings.direction == "alternate" and i % 2):
                path = path[::-1]
            self.move(path[0])
            self.emit("M4 S0")
            for pt in path[1:]:
                self.move(pt, settings, power)
            self.emit("M5 S0")

    def verify_settings(self, settings: Process) -> None:
        settings.verify(self.profile, self.key)
        settings.check_revision(self.revision)
        check(settings.feed <= self.ctx.feed, "feed")
        check(not settings.power or pwm(settings.power, self.ctx.power) > 0, "powerResolution")

    def inside(self, layer: Layer, objects: list[Shape]) -> None:
        air = False
        for index, (depth, cut) in enumerate(plan(layer, objects, self.at, self.budget)):
            check(len(self.sequence) < MAX_CONTOURS, "cutComplex")
            settings = cut.settings
            self.verify_settings(settings)
            if settings.air != air:
                self.emit("M8" if settings.air else "M9")
                air = settings.air
            first = self.blocks + 1
            for _ in range(settings.passes):
                self.vectors([cut.path], settings, index)
            self.sequence.append(
                {
                    "layer": layer.id,
                    "object": cut.object_id,
                    "contour": cut.contour,
                    "depth": depth,
                    "passes": settings.passes,
                    "first": first,
                    "last": self.blocks,
                }
            )
        if air:
            self.emit("M9")

    def object(self, obj: Shape, settings: Process) -> None:
        self.verify_settings(settings)
        if settings.air:
            self.emit("M8")
        if settings.operation == "raster":
            for corner in ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)):
                x, y = transform(obj, corner)
                if self.sheet:
                    check(self.sheet.covers(x, y), "sheetPaths")
                check(self.ctx.valid(x + self.ctx.offset[0], y + self.ctx.offset[1]), "bounds")
            for _ in range(settings.passes):
                for start, row in raster_paths(obj, settings, self.ctx.power):
                    self.move(start)
                    self.emit("M4 S0")
                    for pt, power in row:
                        self.move(pt, settings, power)
                    self.emit("M5 S0")
        else:
            paths = outlines(obj)
            if settings.operation == "fill":
                paths = list(scanlines(paths, settings.interval))
                check(len(paths) <= 50000, "limit")
            for _ in range(settings.passes):
                self.vectors(paths, settings)
        if settings.air:
            self.emit("M9")

    def generate(self, project: Project) -> tuple[bytes, dict[str, Any]]:
        check(project.machineId == self.key, "profileMismatch")
        if project.machineBinding or not self.profile.simulated:
            check(
                project.machineBinding
                and project.machineBinding.revision == self.revision
                and project.machineBinding.profileDigest == identity(self.profile),
                "projectRecheck",
                409,
            )
        self.sheet = project.sheet
        if self.sheet:
            check(self.sheet.fits(self.ctx), "sheetBed")
        if self.profile.simulated:
            self.emit("; OpenLaserPi v1 / simulation / GRBL 1.1 laser mode")
        else:
            check(self.profile.protocol == "grbl" and self.ctx.physical, "physicalLocked", 403)
            target = self.ctx.physical.target if self.ctx.physical else ""
            check(target, "programTarget")
            self.emit("; OpenLaserPi v1 / supervised USB / GRBL 1.1 laser mode")
            self.emit("; OLP-TARGET v1 " + target)
        self.emit("G21 G90 G17 G94 G54")
        self.emit("M5 S0")
        for index, layer in enumerate(project.layers):
            if not layer.visible:
                continue
            objects = [o for o in project.objects if o.layer == layer.id]
            self.emit(f"; OLP-LAYER {index + 1} {normal(layer.name)}")
            if layer.process == "cut" and layer.insideFirst:
                self.inside(layer, objects)
                continue
            while objects:
                chosen = 0
                if layer.settings.optimize and len(objects) > 1:
                    chosen = min(
                        range(len(objects)),
                        key=lambda i: math.dist(self.at, (objects[i].x, objects[i].y)),
                    )
                obj = objects.pop(chosen)
                self.object(obj, obj.override or layer.settings)
        check(self.segments, "noMotion")
        self.emit("M5 S0")
        if self.ctx.air:
            self.emit("M9")
        self.emit("M2")
        program = self.out.getvalue()
        report = preview(io.StringIO(program), self.ctx)
        if self.sequence:
            check(report["total"] == self.blocks, "integrity")
            report["cutSequence"] = self.sequence
        return program.encode("ascii"), report


def pattern(spec: Pattern, key: str, binding: MachineBinding | None = None) -> Project:
    check(spec.process.operation in ("line", "fill", "cut"), "imageOperation")
    if spec.type == "passes":
        check(
            spec.process.operation == "cut" and spec.columns + spec.process.passes - 1 <= 20,
            "limit",
        )
    cut = Process(operation="cut", speed=600, power=0)
    line = Process(operation="line", speed=1000, power=0)
    layer = Layer(
        id="test",
        name=spec.name,
        process="cut" if spec.process.operation == "cut" else "engrave",
        cut=spec.process if spec.process.operation == "cut" else cut,
        engrave=spec.process if spec.process.operation != "cut" else line,
    )
    objects = []
    for j in range(spec.rows):
        for i in range(spec.columns):
            steps = spec.cell + spec.gap
            sp = round(
                spec.process.speed
                + (spec.speedEnd - spec.process.speed) * j / max(1, spec.rows - 1),
                3,
            )
            pct = (
                spec.process.power
                if spec.type == "passes"
                else round(
                    spec.process.power
                    + (spec.powerEnd - spec.process.power) * i / max(1, spec.columns - 1),
                    3,
                )
            )
            passes = spec.process.passes + i if spec.type == "passes" else spec.process.passes
            settings = Process.model_validate(
                {**spec.process.model_dump(), "speed": sp, "power": pct, "passes": passes}
            )
            objects.append(
                Shape(
                    id=f"cell{i}_{j}",
                    layer="test",
                    kind="rect",
                    name=f"{chr(65 + i)}{j + 1} · {sp} {settings.unit.replace('/', '·')}⁻¹ · {pct}% · {passes}×",
                    x=spec.x + i * steps,
                    y=spec.y + j * steps,
                    width=spec.cell,
                    height=spec.cell,
                    override=settings,
                )
            )
    return Project(
        version=1,
        name=spec.name,
        machineId=key,
        machineBinding=binding,
        layers=[layer],
        objects=objects,
    )
