"""Short-lived, credential-bound observations for a planar camera overlay.

The browser holds the frozen JPEG. Only geometry and times are retained here.
These manual discrepancies are never used as safety or motion inputs.
"""

import math
import time
from dataclasses import dataclass
from itertools import combinations
from typing import Annotated, Literal

from openlaserpi.cameras.imaging import Frame
from openlaserpi.cameras.schema import Coordinate, Corners, Resolution
from openlaserpi.core import Model, check, uid
from pydantic import Field

MAX_OBSERVATIONS = 24
LIFETIME = 600
Purpose = Literal["corners", "alignment"]
Revision = Annotated[int, Field(ge=1, strict=True)]
Distance = Annotated[float, Field(ge=0, le=5000, strict=True)]


class Freeze(Model):
    revision: Revision
    profile: str = Field(min_length=1, max_length=96)
    profileRevision: Revision
    instance: str = Field(min_length=1, max_length=64)
    purpose: Purpose


class Review(Model):
    ticket: str = Field(pattern=r"^[a-f0-9]{32}$", repr=False)


class SetCorners(Review):
    corners: Corners


class Mark(Model):
    x: Distance
    y: Distance
    u: Coordinate
    v: Coordinate


class Compare(Review):
    marks: list[Mark] = Field(min_length=3, max_length=12)


@dataclass(frozen=True)
class Context:
    session: str
    camera: str
    revision: int
    profile: str
    profile_revision: int
    width: float
    height: float
    chart: bool


@dataclass(frozen=True)
class Observation:
    context: Context
    purpose: Purpose
    source: Resolution
    pixels: Resolution
    timestamp: float
    expires: float

    def matches(self, frame: Frame) -> bool:
        return self.source == frame.input_size and self.pixels == (frame.width, frame.height)


class Observations:
    def __init__(self) -> None:
        self.active: dict[str, Observation] = {}

    def add(self, context: Context, purpose: Purpose, frame: Frame) -> str:
        now = time.monotonic()
        self.active = {k: v for k, v in self.active.items() if v.expires > now}
        while len(self.active) >= MAX_OBSERVATIONS:
            del self.active[next(iter(self.active))]
        ticket = uid()
        self.active[ticket] = Observation(
            context,
            purpose,
            frame.input_size,
            (frame.width, frame.height),
            frame.timestamp,
            now + LIFETIME,
        )
        return ticket

    def get(self, ticket: str, context: Context, purpose: Purpose) -> Observation:
        item = self.active.get(ticket)
        check(
            item
            and item.context == context
            and item.purpose == purpose
            and item.expires > time.monotonic(),
            "cameraReview",
            409,
        )
        assert item is not None
        return item


def distributed(points: list[tuple[float, float]]) -> bool:
    # Reject duplicates at sub-per-mille distance, including in the observed clicks.
    if any(math.dist(a, b) < 0.001 for a, b in combinations(points, 2)):
        return False
    return any(
        abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) >= 0.01
        for a, b, c in combinations(points, 3)
    )


def discrepancy(item: Observation, marks: list[Mark]):
    context = item.context
    width, height = context.width, context.height
    reference = [(p.x / width, 1 - p.y / height) for p in marks]
    seen = [(p.u, p.v) for p in marks]
    for points in (reference, seen):
        check(
            all(
                0 <= u <= 1 and 0 <= v <= 1 and math.hypot(min(u, 1 - u), min(v, 1 - v)) >= 0.01
                for u, v in points
            )
            and distributed(points),
            "cameraMarks",
        )
    rows = []
    errors = []
    for mark in marks:
        x = width * mark.u
        y = height * (1 - mark.v)
        dx, dy = x - mark.x, y - mark.y
        error = math.hypot(dx, dy)
        errors.append(error)
        rows.append(
            {
                "reference": [mark.x, mark.y],
                "image": [mark.u, mark.v],
                "observed": [x, y],
                "dx": dx,
                "dy": dy,
                "distance": error,
            }
        )
    return {
        "version": 1,
        "type": "manual-overlay-check",
        "units": "mm",
        "chart": context.chart,
        "frameTime": item.timestamp,
        "checkedAt": time.time(),
        "cameraId": context.camera,
        "sourcePixels": item.source,
        "pixels": item.pixels,
        "bed": [width, height],
        "referenceOrigin": "bottom-left",
        "profile": context.profile,
        "profileRevision": context.profile_revision,
        "cameraRevision": context.revision,
        "mmPerPixel": [width / item.pixels[0], height / item.pixels[1]],
        "marks": rows,
        "maximum": max(errors),
        "rms": math.sqrt(math.fsum(e * e for e in errors) / len(errors)),
    }
