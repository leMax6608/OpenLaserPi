"""OpenLaserPi project schema. Millimetre geometry, local bottom-left origin."""

import base64
import binascii
from typing import Annotated, Literal

from pydantic import Field, StrictInt, StringConstraints, model_validator

from openlaserpi.configuration.profiles import Name
from openlaserpi.core import Model
from openlaserpi.gcode.model import Context
from openlaserpi.materials.schema import Process

Id = Annotated[str, StringConstraints(min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")]
Coord = Annotated[float, Field(ge=-10000, le=10000)]
Fraction = Annotated[float, Field(ge=-0.000001, le=1.000001)]
Point = tuple[float, float]
Local = tuple[Fraction, Fraction]


class Raster(Model):
    cols: int = Field(ge=1, le=1000)
    rows: int = Field(ge=1, le=1000)
    pixels: str = Field(min_length=4, max_length=1_340_000)

    @model_validator(mode="after")
    def dimensions(self):
        try:
            if len(base64.b64decode(self.pixels, validate=True)) != self.cols * self.rows:
                raise ValueError("Pixel count mismatch")
        except binascii.Error as exc:
            raise ValueError("Invalid pixel data") from exc
        return self


class Shape(Model):
    id: Id
    layer: Id
    name: Name
    kind: Literal["rect", "ellipse", "line", "polygon", "path", "text", "image"]
    x: Coord
    y: Coord
    width: float = Field(gt=0, le=5000)
    height: float = Field(gt=0, le=5000)
    rotation: float = Field(default=0, ge=-3600, le=3600)
    mirrorX: bool = False
    mirrorY: bool = False
    sides: int = Field(default=6, ge=3, le=128)
    text: str = Field(default="", max_length=120)
    paths: list[list[Local]] = Field(default_factory=list, max_length=5000)
    image: Raster | None = None
    group: Id | None = None
    override: Process | None = None
    source: str = Field(default="", max_length=160)

    @model_validator(mode="after")
    def well_formed(self):
        if (self.kind == "image") != (self.image is not None):
            raise ValueError("Missing or unexpected asset")
        if self.kind in ("path", "text"):
            if not self.paths or any(len(path) < 2 for path in self.paths):
                raise ValueError("Empty path")
            if self.kind == "text" and not self.text:
                raise ValueError("Missing text")
        elif self.paths:
            raise ValueError("Unexpected path")
        return self


class Layer(Model):
    id: Id
    name: Name
    visible: bool = True
    process: Literal["cut", "engrave"] = "engrave"
    insideFirst: bool = False
    cut: Process
    engrave: Process

    @model_validator(mode="after")
    def consistent(self):
        if self.cut.operation != "cut" or self.engrave.operation == "cut":
            raise ValueError("Cut and engraving recipes are separate")
        return self

    @property
    def settings(self) -> Process:
        return self.cut if self.process == "cut" else self.engrave


class Guide(Model):
    axis: Literal["X", "Y"]
    position: Coord


class MachineBinding(Model):
    """Review identifiers, never authorization or a proof of hardware identity."""

    revision: StrictInt = Field(ge=1, le=2147483647)
    profileDigest: str = Field(pattern=r"^[a-f0-9]{64}$")


class Sheet(Model):
    """Measured rectangle in work coordinates. Independent of a recipe's stock metadata."""

    width: float = Field(strict=True, gt=0, le=5000)
    height: float = Field(strict=True, gt=0, le=5000)
    margin: float = Field(default=0, strict=True, ge=0, lt=2500)

    @model_validator(mode="after")
    def interior(self):
        if 2 * self.margin >= min(self.width, self.height):
            raise ValueError("Material has no usable interior")
        return self

    def fits(self, ctx: Context) -> bool:
        x, y, _ = ctx.offset
        return ctx.valid(x, y) and ctx.valid(x + self.width, y + self.height)

    def covers(self, x: float, y: float) -> bool:
        return (
            self.margin - 1e-8 <= x <= self.width - self.margin + 1e-8
            and self.margin - 1e-8 <= y <= self.height - self.margin + 1e-8
        )


class Project(Model):
    version: Literal[1]
    name: Name
    machineId: Id
    machineBinding: MachineBinding | None = None
    sheet: Sheet | None = Field(default=None, exclude_if=lambda value: value is None)
    unit: Literal["mm", "in"] = "mm"
    grid: float = Field(default=5, ge=0.1, le=100)
    snap: bool = True
    guides: list[Guide] = Field(default_factory=list, max_length=80)
    layers: list[Layer] = Field(min_length=1, max_length=64)
    objects: list[Shape] = Field(max_length=1000)
    notes: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def references(self):
        layers = {layer.id for layer in self.layers}
        if len(layers) != len(self.layers) or len({o.id for o in self.objects}) != len(
            self.objects
        ):
            raise ValueError("Duplicate identifier")
        if any(o.layer not in layers for o in self.objects):
            raise ValueError("Unknown layer")
        if (
            sum(len(p) for o in self.objects for p in o.paths) > 80000
            or sum(len(o.image.pixels) for o in self.objects if o.image) > 2_400_000
        ):
            raise ValueError("Project complexity limit")
        return self


class Pattern(Model):
    name: Name
    type: Literal["matrix", "passes"]
    columns: int = Field(ge=1, le=10)
    rows: int = Field(ge=1, le=10)
    cell: float = Field(ge=1, le=60)
    gap: float = Field(default=2, ge=0.5, le=20)
    x: Coord
    y: Coord
    speedEnd: float = Field(gt=0, le=100000)
    powerEnd: float = Field(ge=0, le=100)
    process: Process
